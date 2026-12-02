using LuckyDraw.Web.Data.Repositories;
using LuckyDraw.Web.Models.Settings;

namespace LuckyDraw.Web.Services;

/// <summary>
/// Suy ra bảng nhóm thâm niên từ chính người tham dự (percent + ngày vào làm), không lưu bảng ở đâu khác.
/// Người 100% / 0% (đặt riêng) không nằm trong dữ liệu đầu vào nên không ảnh hưởng và không hiện ra.
/// </summary>
public static class PercentTiers
{
    private const int MaxMonths = 600;

    /// <summary>
    /// Người cùng số % là một nhóm. Mốc giữa hai nhóm liền nhau là số tháng làm ít người nằm sai bên nhất;
    /// nhiều mốc như nhau (không ai có thâm niên ở khoảng đó) thì lấy mốc tròn năm, rồi nửa năm, rồi quý.
    /// </summary>
    public static List<SeniorityTier> Infer(IEnumerable<PercentRow> rows, DateTime eventDate)
    {
        var groups = rows.GroupBy(r => r.Percent)
            .Select(g => (Percent: g.Key, Months: g.Select(r => Seniority.Months(r.JoinDate, eventDate)).OrderBy(m => m).ToArray()))
            .OrderBy(g => g.Months[g.Months.Length / 2])
            .ThenBy(g => g.Percent)
            .ToList();

        var tiers = new List<SeniorityTier>();
        for (var i = 0; i < groups.Count; i++)
        {
            var from = 0;
            if (i > 0)
            {
                var lower = groups[i - 1].Months;
                var upper = groups[i].Months;
                var prev = tiers[^1].FromMonths;
                from = Enumerable.Range(prev + 1, Math.Max(1, MaxMonths - prev))
                    .OrderBy(m => lower.Count(x => x >= m) + upper.Count(x => x < m))
                    .ThenBy(m => m % 12 == 0 ? 0 : m % 6 == 0 ? 1 : m % 3 == 0 ? 2 : 3)
                    .ThenBy(m => m)
                    .First();
            }
            tiers.Add(new SeniorityTier { FromMonths = from, Percent = groups[i].Percent });
        }
        return tiers;
    }

    /// <summary>
    /// Bảng suy ra đủ tin cậy để tự điền % cho người mới: tổng đúng 100. Khác 100 nghĩa là có nhóm đã hết người
    /// hoặc ai đó gõ số lạ vào percent → không tự điền, chờ Admin lưu lại bảng.
    /// </summary>
    public static bool IsComplete(IReadOnlyCollection<SeniorityTier> tiers) => tiers.Sum(t => t.Percent) == 100;
}
