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

    /// <summary>Hiệu ứng ảnh giải: vầng tia sáng vàng xoay chậm phía sau ảnh.</summary>
    public bool ImageRays { get; set; }

    /// <summary>Hiệu ứng ảnh giải: ảnh lắc nhẹ lúc chờ, xoay vòng 3D lúc quay số.</summary>
    public bool ImageMotion { get; set; }

    /// <summary>Hiệu ứng ảnh giải: pháo hoa nhỏ nổ quanh khung ảnh.</summary>
    public bool ImageFireworks { get; set; }

    /// <summary>Hiệu ứng ảnh giải: dải bóng đèn quanh khung ảnh, sáng lần lượt thành vòng chạy (kiểu biển đèn nháy).</summary>
    public bool ImageLights { get; set; }

    /// <summary>Hiệu ứng ảnh giải: hai vệt sáng vàng chạy vòng quanh viền khung ảnh.</summary>
    public bool ImageOrbit { get; set; }

    /// <summary>false = hiệu ứng ảnh chỉ chạy khi đang quay số; true = luôn chạy (trừ lúc màn chúc mừng che).</summary>
    public bool ImageFxAlways { get; set; }
}
