using ClosedXML.Excel;
using LuckyDraw.Web.Models.Entities;
using Microsoft.Extensions.Localization;

namespace LuckyDraw.Web.Services;

/// <summary>Xuất danh sách người trúng ra .xlsx (dùng ở Admin → Kết quả và nút "Tải kết quả" trên màn chiếu).</summary>
public static class ResultExporter
{
    public const string ContentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

    /// <summary>"{tên sự kiện}-yyyyMMdd-HHmm.xlsx", vd "Tiệc tất niên 2026-20261218-0736.xlsx" (giờ Việt Nam).</summary>
    public static string FileName(Event ev)
        => $"{SafeFileStem(LocalizedName.Get(ev), $"ket-qua-su-kien-{ev.EventId}")}-{VnTime.From(DateTime.UtcNow):yyyyMMdd-HHmm}.xlsx";

    /// <summary>Giữ nguyên tên (có dấu, khoảng trắng), chỉ bỏ ký tự Windows không cho dùng trong tên file.</summary>
    private static string SafeFileStem(string? name, string fallback)
    {
        var invalid = Path.GetInvalidFileNameChars().Concat(new[] { '<', '>', ':', '"', '/', '\\', '|', '?', '*' }).ToHashSet();
        var s = new string((name ?? "").Select(c => invalid.Contains(c) || char.IsControl(c) ? ' ' : c).ToArray());
        s = System.Text.RegularExpressions.Regex.Replace(s, @"\s+", " ").Trim().TrimEnd('.', ' ');
        if (s.Length > 100) s = s[..100].TrimEnd('.', ' ');
        return s.Length == 0 ? fallback : s;
    }

    // Màu theo file mẫu (đỏ đô – kem)
    private static readonly XLColor TitleFill = XLColor.FromHtml("#672239");
    private static readonly XLColor InfoFill = XLColor.FromHtml("#F8EFE5");
    private static readonly XLColor InfoText = XLColor.FromHtml("#593E3C");
    private static readonly XLColor HeaderFill = XLColor.FromHtml("#83324A");
    private static readonly XLColor BodyText = XLColor.FromHtml("#352F34");
    private static readonly XLColor PrizeText = XLColor.FromHtml("#762D44");
    private static readonly XLColor StripeFill = XLColor.FromHtml("#FAF4F1");

    /// <summary>Độ rộng cột A–G như file mẫu (đã bỏ cột "Người quay"); chữ dài thì xuống dòng.</summary>
    private static readonly double[] ColumnWidths = { 7.44, 42.55, 15, 24.11, 17.22, 20.78, 23.55 };

    /// <summary>Cột căn giữa: STT, Mã nhân viên, Thời gian quay.</summary>
    private static readonly int[] CenterColumns = { 1, 3, 7 };

    public static byte[] Build(Event ev, IReadOnlyList<DrawResultRow> rows, IStringLocalizer L)
    {
        using var wb = new XLWorkbook();
        wb.Style.Font.FontName = "Calibri";
        wb.Style.Font.FontSize = 11;
        var ws = wb.AddWorksheet(L["Kết quả"].Value);

        string[] headers =
        {
            L["STT"], L["Giải thưởng"], L["Mã nhân viên"], L["Họ tên"], L["Tên tiếng Trung"], L["Bộ phận"],
            L["Thời gian quay"]
        };
        var cols = headers.Length;
        for (var i = 0; i < cols; i++) ws.Column(i + 1).Width = ColumnWidths[i];

        // Dòng 1: tên sự kiện – nền đỏ đô, chữ trắng đậm, giữa
        var title = ws.Range(1, 1, 1, cols).Merge();
        title.Value = LocalizedName.Get(ev);
        title.Style.Fill.BackgroundColor = TitleFill;
        title.Style.Font.SetBold().Font.SetFontSize(19).Font.SetFontColor(XLColor.White);
        title.Style.Alignment.SetHorizontal(XLAlignmentHorizontalValues.Center).Alignment.SetVertical(XLAlignmentVerticalValues.Center);
        ws.Row(1).Height = 39;

        // Dòng 2: ngày sự kiện · giờ xuất – nền kem
        var info = ws.Range(2, 1, 2, cols).Merge();
        info.Value = $"{L["Ngày"].Value}: {ev.EventDate:dd/MM/yyyy} · {L["Xuất lúc"].Value}: {VnTime.Format(DateTime.UtcNow)}";
        info.Style.Fill.BackgroundColor = InfoFill;
        info.Style.Font.FontColor = InfoText;
        info.Style.Alignment.SetHorizontal(XLAlignmentHorizontalValues.Left).Alignment.SetIndent(1)
            .Alignment.SetVertical(XLAlignmentVerticalValues.Center);
        ws.Row(2).Height = 24;

        ws.Row(3).Height = 7;   // khoảng cách mỏng

        // Dòng 4: tiêu đề cột – nền đỏ, chữ trắng đậm
        for (var i = 0; i < cols; i++) ws.Cell(4, i + 1).Value = headers[i];
        var header = ws.Range(4, 1, 4, cols);
        header.Style.Fill.BackgroundColor = HeaderFill;
        header.Style.Font.SetBold().Font.SetFontColor(XLColor.White);
        header.Style.Alignment.Vertical = XLAlignmentVerticalValues.Center;
        ws.Row(4).Height = 28;

        var r = 5;
        foreach (var x in rows)
        {
            ws.Cell(r, 1).Value = r - 4;
            ws.Cell(r, 2).Value = LocalizedName.Prize(x);
            ws.Cell(r, 3).SetValue(x.EmployeeCode);
            ws.Cell(r, 4).Value = x.FullName;
            ws.Cell(r, 5).Value = x.FullNameZh ?? "";
            ws.Cell(r, 6).Value = LocalizedName.Department(x) ?? "";
            ws.Cell(r, 7).Value = VnTime.Format(x.DrawnAt, "dd/MM/yyyy HH:mm:ss");

            // Dòng xen kẽ trắng / hồng nhạt; họ tên đậm, tên giải màu đỏ đô
            var line = ws.Range(r, 1, r, cols);
            line.Style.Fill.BackgroundColor = (r - 5) % 2 == 0 ? XLColor.White : StripeFill;
            line.Style.Font.FontColor = BodyText;
            line.Style.Alignment.SetVertical(XLAlignmentVerticalValues.Center).Alignment.SetWrapText();
            ws.Cell(r, 2).Style.Font.FontColor = PrizeText;
            ws.Cell(r, 4).Style.Font.Bold = true;
            ws.Row(r).Height = 33;
            r++;
        }
        foreach (var c in CenterColumns) ws.Range(4, c, Math.Max(4, r - 1), c).Style.Alignment.Horizontal = XLAlignmentHorizontalValues.Center;

        ws.Range(4, 1, Math.Max(4, r - 1), cols).SetAutoFilter();
        ws.SheetView.FreezeRows(4);

        using var ms = new MemoryStream();
        wb.SaveAs(ms);
        return ms.ToArray();
    }
}
