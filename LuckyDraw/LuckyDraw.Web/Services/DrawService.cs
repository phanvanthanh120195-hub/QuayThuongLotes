using System.Security.Cryptography;
using LuckyDraw.Web.Data;
using LuckyDraw.Web.Data.Repositories;
using LuckyDraw.Web.Models.Entities;

namespace LuckyDraw.Web.Services;

public enum DrawStatus
{
    Ok,
    PrizeUnavailable,
    PrizeFull,
    NotEnoughPeople
}

public record DrawOutcome(DrawStatus Status, Guid BatchId, IReadOnlyList<DrawResultRow> Winners,
    int Quantity, int WonAfter, int PoolSize, int Take);

/// <summary>
/// Logic quay (mục 5 thiết kế). Kết quả được quyết định ở server TRƯỚC, client chỉ diễn hiệu ứng.
///   BEGIN → khoá dòng giải (FOR UPDATE) → đếm còn lại → lấy pool → chọn ngẫu nhiên (RandomNumberGenerator
///   + Fisher–Yates) → INSERT kết quả + nhật ký → COMMIT → SignalR ResultChanged.
/// </summary>
public class DrawService
{
    private const int MaxAttempts = 3;

    private readonly DbConnectionFactory _db;
    private readonly DrawRepository _draws;
    private readonly ResultRepository _results;
    private readonly AuditRepository _auditRepo;
    private readonly AuditService _audit;
    private readonly RealtimeNotifier _realtime;
    private readonly ILogger<DrawService> _log;

    public DrawService(DbConnectionFactory db, DrawRepository draws, ResultRepository results, AuditRepository auditRepo,
        AuditService audit, RealtimeNotifier realtime, ILogger<DrawService> log)
    {
        _db = db;
        _draws = draws;
        _results = results;
        _auditRepo = auditRepo;
        _audit = audit;
        _realtime = realtime;
        _log = log;
    }

    /// <param name="requestId">
    /// Mã lượt quay từ màn chiếu (dùng làm batch_id). Thử lại cùng mã sau lỗi mạng thì trả lại kết quả đã ghi,
    /// không quay thêm – tránh trường hợp DB đã COMMIT nhưng phản hồi bị mất.
    /// </param>
    public async Task<DrawOutcome> DrawAsync(int prizeId, Guid? requestId = null)
    {
        var batchId = requestId is { } id && id != Guid.Empty ? id : Guid.NewGuid();
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                return await DrawOnceAsync(prizeId, batchId);
            }
            catch (Exception ex) when (attempt < MaxAttempts
                                       && PgErrors.Is(ex, PgErrors.UniqueViolation, "ux_draw_result_one_win"))
            {
                // Hai GIẢI KHÁC NHAU quay cùng lúc chọn trúng cùng 1 người (khoá dòng chỉ theo giải).
                // DB chặn bằng unique index → quay lại từ đầu với pool mới.
                _log.LogWarning("Draw collision on prize {PrizeId}, retry {Attempt}", prizeId, attempt);
            }
        }
    }

    private async Task<DrawOutcome> DrawOnceAsync(int prizeId, Guid batchId)
    {
        LockedPrize prize;
        int take, poolSize, wonAfter;

        await using (var conn = await _db.OpenAsync())
        await using (var tx = await conn.BeginTransactionAsync())
        {
            var locked = await _draws.LockPrizeAsync(conn, tx, prizeId);
            if (locked is null)
            {
                await tx.RollbackAsync();
                return new(DrawStatus.PrizeUnavailable, Guid.Empty, Array.Empty<DrawResultRow>(), 0, 0, 0, 0);
            }
            prize = locked;

            var active = await _draws.CountActiveAsync(conn, tx, prizeId);

            // Thử lại một lượt đã ghi xong (đang khoá dòng giải nên không chạy song song được với chính nó)
            if (await _draws.BatchExistsAsync(conn, tx, prizeId, batchId))
            {
                await tx.RollbackAsync();
                _log.LogInformation("Draw replay on prize {PrizeId}, batch {BatchId}", prizeId, batchId);
                var done = await _results.ListBatchAsync(batchId);
                return new(DrawStatus.Ok, batchId, done, prize.Quantity, active, 0, done.Count);
            }
            var remaining = prize.Quantity - active;
            if (remaining <= 0)
            {
                await tx.RollbackAsync();
                return new(DrawStatus.PrizeFull, Guid.Empty, Array.Empty<DrawResultRow>(), prize.Quantity, active, 0, 0);
            }

            // Quay lại người vắng mặt thì chỉ còn 1 suất → chỉ quay 1 người
            take = Math.Min(prize.DrawPerTurn, remaining);
            var pool = await _draws.GetPoolAsync(conn, tx, prize);

            // Tỉ lệ theo participant.percent: 100 = trúng luôn, 0 = loại, còn lại chia nhóm theo số %
            var forced = pool.Where(m => m.Percent >= 100).ToList();
            var normal = pool.Where(m => m.Percent is null or (> 0 and < 100)).ToList();
            var groups = GroupByPercent(normal);
            poolSize = forced.Count + normal.Count;
            if (poolSize < take)
            {
                await tx.RollbackAsync();
                return new(DrawStatus.NotEnoughPeople, Guid.Empty, Array.Empty<DrawResultRow>(), prize.Quantity, active, poolSize, take);
            }

            // Người 100% lấy trước (nhiều hơn số suất thì chọn ngẫu nhiên, người còn lại chờ lượt sau), thiếu mới rút theo nhóm
            var chosen = PickRandom(forced, Math.Min(take, forced.Count));
            var forcedCodes = chosen.Select(c => c.EmployeeCode).ToList();
            chosen.AddRange(PickByGroupPercent(groups, take - chosen.Count));
            await _draws.InsertResultsAsync(conn, tx, prize, chosen.Select(c => c.ParticipantId).ToList(), batchId, _audit.CurrentUser);
            await _auditRepo.InsertAsync(_audit.Build(AuditActions.Draw, prize.EventId, "prize", prizeId, new
            {
                batch = batchId,
                codes = chosen.Select(c => c.EmployeeCode),
                pool = poolSize,
                // Ghi lại tỉ lệ đã dùng để đối soát (chỉ Admin xem được nhật ký)
                weights = groups.Select(g => new { percent = g.Percent, people = g.Members.Count }),
                noPercent = normal.Count(m => m.Percent is null),
                forced = forcedCodes,
                excluded = pool.Where(m => m.Percent <= 0).Select(m => m.EmployeeCode)
            }), conn, tx);
            await tx.CommitAsync();
            wonAfter = active + take;
        }

        await _realtime.ResultChanged(prize.EventId, prizeId);
        var winners = await _results.ListBatchAsync(batchId);
        return new(DrawStatus.Ok, batchId, winners, prize.Quantity, wonAfter, poolSize, take);
    }

    public sealed record PercentGroup(int Percent, List<PoolMember> Members);

    /// <summary>
    /// Người có cùng số % là một nhóm, cả nhóm chia nhau số % đó (300 người ghi 50 thì cả 300 người có 50%).
    /// Người chưa điền % vào nhóm có % thấp nhất; nếu không ai có % thì tất cả là một nhóm (cơ hội như nhau).
    /// </summary>
    public static List<PercentGroup> GroupByPercent(IReadOnlyList<PoolMember> pool)
    {
        var lowest = pool.Min(m => m.Percent) ?? 1;
        return pool.GroupBy(m => m.Percent ?? lowest)
            .OrderBy(g => g.Key)
            .Select(g => new PercentGroup(g.Key, g.ToList()))
            .ToList();
    }

    /// <summary>
    /// Rút k người không trùng. Mỗi lần rút: chọn 1 nhóm theo % (chỉ tính các nhóm còn người, % &gt; 0 – nhóm hết người
    /// thì % của nó chia lại theo tỉ lệ cho các nhóm còn lại), rồi chọn ngẫu nhiên đều 1 người trong nhóm đó.
    /// Gọi khi tổng số người ở các nhóm % &gt; 0 đã ≥ k.
    /// </summary>
    public static List<PoolMember> PickByGroupPercent(IReadOnlyList<PercentGroup> groups, int k)
    {
        var left = groups.Where(g => g.Percent > 0 && g.Members.Count > 0)
            .Select(g => (g.Percent, Members: g.Members.ToList()))
            .ToList();
        if (k < 0 || k > left.Sum(g => g.Members.Count)) throw new ArgumentOutOfRangeException(nameof(k));

        var chosen = new List<PoolMember>(k);
        for (var n = 0; n < k; n++)
        {
            var r = RandomNumberGenerator.GetInt32(left.Sum(g => g.Percent));
            var gi = 0;
            while (r >= left[gi].Percent) r -= left[gi++].Percent;

            var members = left[gi].Members;
            var mi = RandomNumberGenerator.GetInt32(members.Count);
            chosen.Add(members[mi]);
            members[mi] = members[^1];
            members.RemoveAt(members.Count - 1);
            if (members.Count == 0) left.RemoveAt(gi);
        }
        return chosen;
    }

    /// <summary>Chọn k người không trùng: Fisher–Yates dừng sau k bước, số ngẫu nhiên mật mã.</summary>
    public static List<T> PickRandom<T>(IReadOnlyList<T> pool, int k)
    {
        if (k < 0 || k > pool.Count) throw new ArgumentOutOfRangeException(nameof(k));
        var arr = pool.ToArray();
        for (var i = 0; i < k; i++)
        {
            var j = i + RandomNumberGenerator.GetInt32(arr.Length - i);
            (arr[i], arr[j]) = (arr[j], arr[i]);
        }
        return arr.Take(k).ToList();
    }
}
