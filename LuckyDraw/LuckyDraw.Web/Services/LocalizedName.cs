using System.Globalization;
using LuckyDraw.Web.Models.Entities;
using LuckyDraw.Web.Models.Settings;
using Microsoft.Extensions.Localization;

namespace LuckyDraw.Web.Services;

/// <summary>
/// Chọn tên theo ngôn ngữ đang dùng (mục 7.2 thiết kế):
///   zh-TW → zhTw ?? vi | zh-CN → zhCn ?? zhTw ?? vi | en → en ?? vi | khác → vi
/// </summary>
public static class LocalizedName
{
    public static string Get(string vi, string? zhTw, string? zhCn, string? en, CultureInfo? culture = null)
    {
        var name = (culture ?? CultureInfo.CurrentUICulture).Name;
        static string? N(string? s) => string.IsNullOrWhiteSpace(s) ? null : s;
        return name switch
        {
            "zh-TW" => N(zhTw) ?? vi,
            "zh-CN" => N(zhCn) ?? N(zhTw) ?? vi,
            _ when name.StartsWith("en") => N(en) ?? vi,
            _ => vi
        };
    }

    public static string Get(IMultiLangName x) => Get(x.NameVi, x.NameZhTw, x.NameZhCn, x.NameEn);

    /// <summary>
    /// Dòng phụ tiếng Trung hiện dưới tên chính trên màn chiếu (tiêu đề sự kiện, tên giải): ưu tiên 简体, chưa nhập thì 繁體.
    /// Người xem đang chọn tiếng Trung (tên chính đã là tiếng Trung) hoặc chưa nhập → null (không hiện).
    /// </summary>
    public static string? Zh(string? zhTw, string? zhCn, CultureInfo? culture = null)
    {
        if ((culture ?? CultureInfo.CurrentUICulture).Name.StartsWith("zh")) return null;
        return !string.IsNullOrWhiteSpace(zhCn) ? zhCn.Trim() : !string.IsNullOrWhiteSpace(zhTw) ? zhTw.Trim() : null;
    }

    public static string? Zh(IMultiLangName x) => Zh(x.NameZhTw, x.NameZhCn);

    /// <summary>Phần thưởng của giải theo ngôn ngữ người xem (cùng quy tắc dự phòng như tên); chưa nhập → null.</summary>
    public static string? Reward(Prize p)
    {
        var any = new[] { p.RewardVi, p.RewardZhTw, p.RewardZhCn, p.RewardEn }.FirstOrDefault(s => !string.IsNullOrWhiteSpace(s));
        if (any is null) return null;
        // Tiếng Việt trống thì lấy ngôn ngữ đầu tiên có nhập làm dự phòng
        return Get(string.IsNullOrWhiteSpace(p.RewardVi) ? any : p.RewardVi, p.RewardZhTw, p.RewardZhCn, p.RewardEn);
    }

    public static string Get(LocalizedText? t) => t is null ? "" : Get(t.Vi ?? "", t.ZhTW, t.ZhCN, t.En);

    /// <summary>Tên người: zh-TW / zh-CN → 姓名 nếu có, còn lại → họ tên tiếng Việt.</summary>
    public static string Person(string fullName, string? fullNameZh, CultureInfo? culture = null)
    {
        var name = (culture ?? CultureInfo.CurrentUICulture).Name;
        return name.StartsWith("zh") && !string.IsNullOrWhiteSpace(fullNameZh) ? fullNameZh : fullName;
    }

    public static string Person(Participant p) => Person(p.FullName, p.FullNameZh);
    public static string Person(DrawResultRow r) => Person(r.FullName, r.FullNameZh);

    public static string? Department(ParticipantRow r)
        => r.DepartmentNameVi is null ? null : Get(r.DepartmentNameVi, r.DepartmentNameZhTw, r.DepartmentNameZhCn, r.DepartmentNameEn);

    public static string? WonPrize(ParticipantRow r)
        => r.WonPrizeNameVi is null ? null : Get(r.WonPrizeNameVi, r.WonPrizeNameZhTw, r.WonPrizeNameZhCn, r.WonPrizeNameEn);

    public static string? Department(DrawResultRow r)
        => r.DepartmentNameVi is null ? null : Get(r.DepartmentNameVi, r.DepartmentNameZhTw, r.DepartmentNameZhCn, r.DepartmentNameEn);

    /// <summary>Tên giải của kết quả; giải con kèm tên nhóm: "Giải 7 · Xe máy điện".</summary>
    public static string Prize(DrawResultRow r)
    {
        var name = Get(r.PrizeNameVi, r.PrizeNameZhTw, r.PrizeNameZhCn, r.PrizeNameEn);
        return string.IsNullOrWhiteSpace(r.GroupNameVi)
            ? name
            : Get(r.GroupNameVi, r.GroupNameZhTw, r.GroupNameZhCn, r.GroupNameEn) + " · " + name;
    }

    /// <summary>Tên giải đầy đủ để hiển thị: giải con kèm tên nhóm ("Giải 7 · Xe máy điện").</summary>
    public static string FullName(Prize p) => p.Parent is null ? Get(p) : Get(p.Parent) + " · " + Get(p);
}

/// <summary>DB lưu UTC (TIMESTAMPTZ); hiển thị theo giờ Việt Nam.</summary>
public static class VnTime
{
    private static readonly TimeZoneInfo Zone = Find();

    private static TimeZoneInfo Find()
    {
        foreach (var id in new[] { "Asia/Ho_Chi_Minh", "SE Asia Standard Time" })
        {
            try { return TimeZoneInfo.FindSystemTimeZoneById(id); } catch (TimeZoneNotFoundException) { }
        }
        return TimeZoneInfo.CreateCustomTimeZone("ICT", TimeSpan.FromHours(7), "ICT", "ICT");
    }

    public static DateTime From(DateTime utc)
        => TimeZoneInfo.ConvertTimeFromUtc(utc.Kind == DateTimeKind.Utc ? utc : DateTime.SpecifyKind(utc, DateTimeKind.Utc), Zone);

    public static string Format(DateTime? utc, string format = "dd/MM/yyyy HH:mm")
        => utc is null ? "" : From(utc.Value).ToString(format, CultureInfo.InvariantCulture);
}

/// <summary>Chữ Trung (giản thể) ghi thêm sau chữ Việt trên màn chiếu, lấy từ bản dịch zh-CN có sẵn (thiếu thì zh-TW).</summary>
public static class ZhLabel
{
    private static readonly CultureInfo ZhCn = CultureInfo.GetCultureInfo("zh-CN");
    private static readonly CultureInfo ZhTw = CultureInfo.GetCultureInfo("zh-TW");

    /// <summary>Bản dịch zh-CN (thiếu thì zh-TW) của <paramref name="key"/>; trả "" khi màn chiếu không dùng tiếng Việt (tránh lặp chữ).</summary>
    public static string Get(IStringLocalizer L, string key)
    {
        if (!CultureInfo.CurrentUICulture.Name.StartsWith("vi", StringComparison.OrdinalIgnoreCase)) return "";
        var old = CultureInfo.CurrentUICulture;
        try
        {
            CultureInfo.CurrentUICulture = ZhCn;
            var s = L[key];
            if (s.ResourceNotFound) { CultureInfo.CurrentUICulture = ZhTw; s = L[key]; }
            return s.ResourceNotFound ? "" : s.Value;
        }
        finally
        {
            CultureInfo.CurrentUICulture = old;
        }
    }
}

public static class Seniority
{
    /// <summary>Số tháng thâm niên tròn tính tới ngày sự kiện (khớp cách SQL so sánh ngày).</summary>
    public static int Months(DateTime joinDate, DateTime eventDate)
    {
        var months = (eventDate.Year - joinDate.Year) * 12 + eventDate.Month - joinDate.Month;
        // join_date <= event_date - n tháng  ⇔ đủ n tháng (AddMonths tự xử lý tháng thiếu ngày, như make_interval)
        while (months > 0 && joinDate.Date > eventDate.Date.AddMonths(-months)) months--;
        return Math.Max(0, months);
    }

    /// <summary>Hiển thị thâm niên theo năm: 16 → "1 năm 4 tháng", 24 → "2 năm", 5 → "5 tháng".
    /// Phía trình duyệt: Participants/Form.cshtml (seniorityText) làm y hệt.</summary>
    public static string Format(IStringLocalizer L, int months)
    {
        int y = months / 12, m = months % 12;
        if (y == 0) return L["{0} tháng", m];
        return m == 0 ? L["{0} năm", y] : L["{0} năm {1} tháng", y, m];
    }
}
