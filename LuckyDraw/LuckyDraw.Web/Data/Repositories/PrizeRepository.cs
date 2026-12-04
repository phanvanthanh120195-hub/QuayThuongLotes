using Dapper;
using LuckyDraw.Web.Models.Entities;
using Npgsql;

namespace LuckyDraw.Web.Data.Repositories;

public class PrizeRepository
{
    private readonly DbConnectionFactory _db;
    public PrizeRepository(DbConnectionFactory db) => _db = db;

    private const string Columns = @"p.prize_id, p.event_id, p.sort_order, p.name_vi, p.name_zh_tw, p.name_zh_cn, p.name_en,
        p.quantity, p.draw_per_turn, p.draw_type, p.spin_seconds, p.stop_seconds,
        p.min_seniority_months, p.max_seniority_months, p.image_path, p.is_active,
        p.reward_vi, p.reward_zh_tw, p.reward_zh_cn, p.reward_en, p.parent_id, p.is_group";

    /// <summary>Danh sách giải của sự kiện + đã trúng bao nhiêu + còn bao nhiêu người đủ điều kiện.</summary>
    public async Task<IReadOnlyList<Prize>> ListByEventAsync(int eventId)
    {
        const string sql = $@"
            SELECT {Columns},
                   (SELECT count(*) FROM luckydraw.draw_result r
                     WHERE r.prize_id = p.prize_id AND NOT r.is_removed)::int AS won_count,
                   (SELECT count(*) FROM luckydraw.participant pa
                     WHERE pa.event_id = p.event_id
                       AND NOT pa.is_absent
                       AND (p.min_seniority_months IS NULL
                            OR pa.join_date <= (e.event_date - make_interval(months => p.min_seniority_months))::date)
                       AND (p.max_seniority_months IS NULL
                            OR pa.join_date >  (e.event_date - make_interval(months => p.max_seniority_months))::date)
                       AND NOT EXISTS (SELECT 1 FROM luckydraw.draw_result r
                                        WHERE r.event_id = pa.event_id
                                          AND r.participant_id = pa.participant_id
                                          AND NOT r.is_removed))::int AS eligible_count
            FROM luckydraw.prize p
            JOIN luckydraw.event e ON e.event_id = p.event_id
            LEFT JOIN luckydraw.prize g ON g.prize_id = p.parent_id
            WHERE p.event_id = @eventId
            ORDER BY COALESCE(g.sort_order, p.sort_order), COALESCE(g.prize_id, p.prize_id),
                     (p.parent_id IS NOT NULL), p.sort_order, p.prize_id";
        await using var conn = await _db.OpenAsync();
        var list = (await conn.QueryAsync<Prize>(sql, new { eventId })).AsList();
        LinkGroups(list);
        return list;
    }

    /// <summary>
    /// Gắn nhóm ↔ giải con. Giải nhóm không quay nên số lượng / đã trúng của nó = tổng các giải con đang bật
    /// (khi cộng tổng toàn sự kiện phải bỏ giải nhóm – xem Prize.Countable).
    /// </summary>
    public static void LinkGroups(IReadOnlyList<Prize> list)
    {
        var byId = list.ToDictionary(p => p.PrizeId);
        foreach (var p in list)
        {
            if (p.ParentId is int pid && byId.TryGetValue(pid, out var g))
            {
                p.Parent = g;
                g.Children.Add(p);
            }
        }
        foreach (var g in list.Where(p => p.IsGroup))
        {
            g.Quantity = g.Children.Where(c => c.IsActive).Sum(c => c.Quantity);
            g.WonCount = g.Children.Sum(c => c.WonCount);
        }
    }

    public async Task<Prize?> GetAsync(int eventId, int prizeId)
    {
        const string sql = $@"
            SELECT {Columns},
                   (SELECT count(*) FROM luckydraw.draw_result r WHERE r.prize_id = p.prize_id AND NOT r.is_removed)::int AS won_count
            FROM luckydraw.prize p
            WHERE p.prize_id = @prizeId AND p.event_id = @eventId";
        await using var conn = await _db.OpenAsync();
        return await conn.QuerySingleOrDefaultAsync<Prize>(sql, new { eventId, prizeId });
    }

    public async Task<int> InsertAsync(Prize p)
    {
        const string sql = @"
            INSERT INTO luckydraw.prize (event_id, sort_order, name_vi, name_zh_tw, name_zh_cn, name_en, quantity, draw_per_turn,
                                         draw_type, spin_seconds, stop_seconds, min_seniority_months, max_seniority_months,
                                         image_path, is_active, reward_vi, reward_zh_tw, reward_zh_cn, reward_en, parent_id, is_group)
            VALUES (@EventId,
                    CASE WHEN @SortOrder > 0 THEN @SortOrder
                         ELSE (SELECT coalesce(max(sort_order), 0) + 1 FROM luckydraw.prize
                                WHERE event_id = @EventId AND parent_id IS NOT DISTINCT FROM @ParentId) END,
                    @NameVi, @NameZhTw, @NameZhCn, @NameEn, @Quantity, @DrawPerTurn, @DrawType, @SpinSeconds, @StopSeconds,
                    @MinSeniorityMonths, @MaxSeniorityMonths, @ImagePath, @IsActive, @RewardVi, @RewardZhTw, @RewardZhCn, @RewardEn,
                    @ParentId, @IsGroup)
            RETURNING prize_id";
        await using var conn = await _db.OpenAsync();
        return await conn.ExecuteScalarAsync<int>(sql, p);
    }

    public async Task<bool> UpdateAsync(Prize p)
    {
        const string sql = @"
            UPDATE luckydraw.prize
               SET name_vi = @NameVi, name_zh_tw = @NameZhTw, name_zh_cn = @NameZhCn, name_en = @NameEn,
                   quantity = @Quantity, draw_per_turn = @DrawPerTurn, draw_type = @DrawType,
                   spin_seconds = @SpinSeconds, stop_seconds = @StopSeconds,
                   min_seniority_months = @MinSeniorityMonths, max_seniority_months = @MaxSeniorityMonths,
                   image_path = @ImagePath, is_active = @IsActive,
                   reward_vi = @RewardVi, reward_zh_tw = @RewardZhTw, reward_zh_cn = @RewardZhCn, reward_en = @RewardEn,
                   parent_id = @ParentId, is_group = @IsGroup,
                   sort_order = CASE WHEN parent_id IS NOT DISTINCT FROM @ParentId THEN sort_order
                                     ELSE (SELECT coalesce(max(s.sort_order), 0) + 1 FROM luckydraw.prize s
                                            WHERE s.event_id = @EventId AND s.parent_id IS NOT DISTINCT FROM @ParentId) END,
                   updated_at = now()
             WHERE prize_id = @PrizeId AND event_id = @EventId";
        await using var conn = await _db.OpenAsync();
        return await conn.ExecuteAsync(sql, p) == 1;
    }

    public async Task<bool> SetActiveAsync(int eventId, int prizeId, bool active)
    {
        await using var conn = await _db.OpenAsync();
        return await conn.ExecuteAsync(
            "UPDATE luckydraw.prize SET is_active = @active, updated_at = now() WHERE prize_id = @prizeId AND event_id = @eventId",
            new { eventId, prizeId, active }) == 1;
    }

    /// <summary>Đánh lại thứ tự 1..n theo mảng id truyền vào.</summary>
    public async Task ReorderAsync(int eventId, IReadOnlyList<int> orderedIds)
    {
        const string sql = @"
            UPDATE luckydraw.prize p
               SET sort_order = x.ord, updated_at = now()
              FROM unnest(@ids::int[]) WITH ORDINALITY AS x(id, ord)
             WHERE p.prize_id = x.id AND p.event_id = @eventId";
        await using var conn = await _db.OpenAsync();
        await conn.ExecuteAsync(sql, new { eventId, ids = orderedIds.ToArray() });
    }

    /// <summary>Giải đã có kết quả (kể cả đã xoá mềm) thì DB chặn (FK) → PostgresException 23503.</summary>
    public async Task<bool> DeleteAsync(int eventId, int prizeId)
    {
        await using var conn = await _db.OpenAsync();
        return await conn.ExecuteAsync("DELETE FROM luckydraw.prize WHERE prize_id = @prizeId AND event_id = @eventId",
            new { eventId, prizeId }) == 1;
    }

    /// <summary>Import: thêm nhiều giải trong 1 lệnh. replaceAll = xoá hết giải cũ của sự kiện trước.</summary>
    public async Task<int> InsertManyAsync(int eventId, IReadOnlyList<Prize> rows, bool replaceAll, NpgsqlConnection conn, NpgsqlTransaction tx)
    {
        if (replaceAll)
        {
            await conn.ExecuteAsync("DELETE FROM luckydraw.prize WHERE event_id = @eventId", new { eventId }, tx);
        }
        const string sql = @"
            INSERT INTO luckydraw.prize (event_id, sort_order, name_vi, name_zh_tw, name_zh_cn, name_en, quantity, draw_per_turn,
                                         draw_type, spin_seconds, stop_seconds, min_seniority_months, max_seniority_months, image_path, is_group)
            SELECT @eventId, x.sort_order, x.name_vi, x.name_zh_tw, x.name_zh_cn, x.name_en, x.quantity, x.draw_per_turn,
                   x.draw_type, x.spin_seconds, x.stop_seconds, x.min_m, x.max_m, x.img, x.grp
            FROM unnest(@Sort::int[], @NameVi::text[], @NameZhTw::text[], @NameZhCn::text[], @NameEn::text[], @Quantity::int[],
                        @PerTurn::int[], @DrawType::smallint[], @Spin::int[], @Stop::int[], @MinM::int[], @MaxM::int[], @Img::text[],
                        @Grp::bool[])
                 AS x(sort_order, name_vi, name_zh_tw, name_zh_cn, name_en, quantity, draw_per_turn, draw_type,
                      spin_seconds, stop_seconds, min_m, max_m, img, grp)
            RETURNING prize_id, name_vi";
        var created = (await conn.QueryAsync<(int PrizeId, string NameVi)>(sql, new
        {
            eventId,
            Sort = rows.Select(r => r.SortOrder).ToArray(),
            NameVi = rows.Select(r => r.NameVi).ToArray(),
            NameZhTw = rows.Select(r => r.NameZhTw).ToArray(),
            NameZhCn = rows.Select(r => r.NameZhCn).ToArray(),
            NameEn = rows.Select(r => r.NameEn).ToArray(),
            Quantity = rows.Select(r => r.Quantity).ToArray(),
            PerTurn = rows.Select(r => r.DrawPerTurn).ToArray(),
            DrawType = rows.Select(r => r.DrawType).ToArray(),
            Spin = rows.Select(r => r.SpinSeconds).ToArray(),
            Stop = rows.Select(r => r.StopSeconds).ToArray(),
            MinM = rows.Select(r => r.MinSeniorityMonths).ToArray(),
            MaxM = rows.Select(r => r.MaxSeniorityMonths).ToArray(),
            Img = rows.Select(r => r.ImagePath).ToArray(),
            Grp = rows.Select(r => r.IsGroup).ToArray()
        }, tx)).AsList();

        // Giải con (cột group_name): gắn vào giải nhóm vừa thêm, dùng chung thâm niên của nhóm.
        // Tên giải không trùng trong file (ImportService kiểm tra) nên ghép theo tên được.
        var idByName = created.GroupBy(c => c.NameVi, StringComparer.OrdinalIgnoreCase)
            .ToDictionary(g => g.Key, g => g.First().PrizeId, StringComparer.OrdinalIgnoreCase);
        var links = rows.Where(r => r.ImportGroupName != null && idByName.ContainsKey(r.NameVi) && idByName.ContainsKey(r.ImportGroupName))
            .Select(r => (Child: idByName[r.NameVi], Group: idByName[r.ImportGroupName!]))
            .ToList();
        if (links.Count > 0)
        {
            await conn.ExecuteAsync(@"
                UPDATE luckydraw.prize c
                   SET parent_id = g.prize_id,
                       min_seniority_months = g.min_seniority_months, max_seniority_months = g.max_seniority_months
                  FROM unnest(@child::int[], @grp::int[]) AS x(child, grp)
                  JOIN luckydraw.prize g ON g.prize_id = x.grp
                 WHERE c.prize_id = x.child AND c.event_id = @eventId",
                new { eventId, child = links.Select(l => l.Child).ToArray(), grp = links.Select(l => l.Group).ToArray() }, tx);
        }
        return created.Count;
    }
}
