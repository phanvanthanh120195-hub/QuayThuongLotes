using LuckyDraw.Web.Models.ViewModels;
using LuckyDraw.Web.Services;
using Microsoft.AspNetCore.Mvc;

namespace LuckyDraw.Web.Areas.Admin.Controllers;

/// <summary>
/// Tải ảnh lên từ form Giải thưởng / Người tham dự (lựa chọn "Tải ảnh lên" cạnh ô đường dẫn).
/// Lưu vào wwwroot/images/GiaiThuong (kind=prize) hoặc wwwroot/images/photos (kind=photo), trả về đường dẫn
/// để admin.js điền vào ô ảnh – form vẫn lưu đường dẫn như khi nhập tay. Chống CSRF: header RequestVerificationToken.
/// </summary>
public class ImagesController : AdminControllerBase
{
    private const long MaxImageBytes = 5 * 1024 * 1024;
    private readonly IFileStorage _files;

    public ImagesController(IFileStorage files) => _files = files;

    [HttpPost("/admin/images/upload")]
    [RequestSizeLimit(MaxImageBytes + 64 * 1024)]
    public async Task<IActionResult> Upload(IFormFile? file, string? kind)
    {
        var folder = kind switch
        {
            "prize" => ImagePathInput.PrizeFolder,
            "photo" => ImagePathInput.PhotoFolder,
            _ => null
        };
        if (folder is null) return BadRequest(new { ok = false, error = L["Loại ảnh không hợp lệ."].Value });
        if (file is null || file.Length == 0) return BadRequest(new { ok = false, error = L["Chưa chọn ảnh."].Value });

        var webRoot = HttpContext.RequestServices.GetRequiredService<IWebHostEnvironment>().WebRootPath;
        var relativeFolder = folder.TrimStart('~', '/', '\\').Replace('/', Path.DirectorySeparatorChar);
        var physicalFolder = Path.Combine(webRoot, relativeFolder);
        Directory.CreateDirectory(physicalFolder);

        var up = await _files.SaveImageToWebFolderAsync(file, folder, MaxImageBytes);
        if (!up.Ok) return BadRequest(new { ok = false, error = UploadError(up) });

        var ev = await WorkingEventAsync();
        await Audit.LogAsync(AuditActions.ImageUpload, ev?.EventId, kind, null, new { path = up.Path });
        return Ok(new { ok = true, path = up.Path });
    }
}
