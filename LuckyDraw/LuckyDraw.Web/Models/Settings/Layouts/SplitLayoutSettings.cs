namespace LuckyDraw.Web.Models.Settings;

/// <summary>
/// Cấu hình riêng của bố cục "Hai khung": khung trái = thông tin + ảnh giải lớn, khung phải = ô quay số + nút.
/// Ô nhập: Areas/Admin/Views/Theme/Layouts/split.cshtml · kẹp giá trị: ThemeController.Sanitize ·
/// áp lên màn chiếu: draw.js applyTheme (biến CSS --split-left, class split-no-progress).
/// </summary>
public class SplitLayoutSettings
{
    /// <summary>Độ rộng khung trái (% chiều rộng vùng hai khung), 25–50.</summary>
    public int LeftWidth { get; set; } = 36;

    /// <summary>Hiện thanh "Đã trao x / y suất" ở đáy khung trái.</summary>
    public bool ShowProgress { get; set; } = true;
}
