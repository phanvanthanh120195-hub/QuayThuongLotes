namespace LuckyDraw.Web.Models.Settings;

/// <summary>Một bố cục màn chiếu. Key cũng là tên file của bố cục (xem LayoutRegistry).</summary>
public record LayoutInfo(string Key, string Label, string Description);

/// <summary>
/// DANH SÁCH bố cục màn chiếu – nơi duy nhất cần đăng ký khi thêm bố cục mới.
/// Mỗi bố cục (Key = "classic", "split"…) gồm các file đặt tên theo Key:
///   Views/Home/Layouts/{key}.cshtml                 – sắp xếp màn chiếu (dùng lại mảnh trong Views/Home/Parts)
///   wwwroot/css/layouts/{key}.css                   – CSS riêng, mọi quy tắc bắt đầu bằng body.layout-{key}
///   wwwroot/images/layouts/{key}.svg                – hình thu nhỏ để chọn trong Admin › Giao diện
///   Areas/Admin/Views/Theme/Layouts/{key}.cshtml    – các ô cấu hình riêng (nếu có)
///   Models/Settings/Layouts/{Key}LayoutSettings.cs  – cấu hình riêng, thêm 1 thuộc tính vào LayoutOptions
/// draw.js dùng chung cho mọi bố cục: mỗi bố cục phải có các phần tử bắt buộc
/// (#slots, #btnStart, #prizeName, #prizeReward, #prizeImg, #medal, #medalNum, #progressTxt, #warn, #prev, #next,
///  #eventTitle, #eventTitleZh) – phần tử khác là tuỳ chọn, có thì draw.js điền.
/// </summary>
public static class LayoutRegistry
{
    public const string Default = "classic";

    public static readonly LayoutInfo[] All =
    {
        new("classic", "Cổ điển", "Tiêu đề, giải thưởng và ô quay số xếp giữa màn hình"),
        new("split", "Hai khung", "Khung trái: tên và ảnh giải lớn · khung phải: ô quay số và nút")
    };

    /// <summary>Key hợp lệ (đã đăng ký) – không hợp lệ thì về bố cục mặc định. Dùng trước khi ghép tên file.</summary>
    public static string Resolve(string? key) => All.Any(l => l.Key == key) ? key! : Default;
}

/// <summary>Cấu hình riêng của từng bố cục (lưu trong theme_json → "layouts"). Đổi bố cục không mất cấu hình bố cục kia.</summary>
public class LayoutOptions
{
    public ClassicLayoutSettings Classic { get; set; } = new();
    public SplitLayoutSettings Split { get; set; } = new();
}
