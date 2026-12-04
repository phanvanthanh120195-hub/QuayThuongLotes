using LuckyDraw.Web.Models.Entities;
using LuckyDraw.Web.Models.Settings;
using LuckyDraw.Web.Services;

namespace LuckyDraw.Web.Models.Dtos;

/// <summary>Dữ liệu màn chiếu nhận từ /api/view/event. Tên đã chọn sẵn theo ngôn ngữ người xem.</summary>
public record EventViewDto(
    int EventId,
    string Name,
    string Date,
    string? Location,
    int CodeLength,
    string[] CodeChars,
    ThemeSettings Theme,
    ThemePresetDto Preset,
    SoundViewDto Sound,
    bool CanDraw,
    string? UserName,
    // Dòng phụ tiếng Trung dưới tiêu đề (null = không hiện, xem LocalizedName.Zh)
    string? NameZh);

public record ThemePresetDto(string Bg, string Accent, bool Light);

public record SoundViewDto(
    string Mode,
    int Volume,
    bool DuckOnSpin,
    string PlaylistEnd,
    IReadOnlyList<string> Playlist,
    IReadOnlyDictionary<string, string> PrizeTracks,
    IReadOnlyDictionary<string, string> Effects,
    // Nhạc nền chung – phát khi không có danh sách phát / nhạc riêng của giải
    string? Main);

public record PrizeViewDto(
    int PrizeId,
    int Order,
    string Name,
    string? ImagePath,
    int Quantity,
    int DrawPerTurn,
    int DrawType,
    int SpinSeconds,
    int StopSeconds,
    int Won,
    int Remaining,
    int Eligible,
    int NextTake,
    int? MinSeniorityMonths,
    int? MaxSeniorityMonths,
    // Phần thưởng theo ngôn ngữ người xem (vd. "20 triệu tiền mặt"); null = chưa nhập
    string? Reward,
    // Tên giải / phần thưởng tiếng Trung, hiện trong ngoặc ở popup "Thông tin giải thưởng" (null = không hiện)
    string? NameZh,
    string? RewardZh,
    // Giải con (vd. 7.1 thuộc Giải 7): nhóm, tên nhóm, phần thưởng chính của nhóm; null = giải không thuộc nhóm
    int? GroupId = null,
    string? GroupName = null,
    string? GroupNameZh = null,
    string? GroupReward = null);

public record ResultViewDto(
    long ResultId,
    int PrizeId,
    string PrizeName,
    string Code,
    string Name,
    string? Department,
    string DrawnAt,
    Guid BatchId,
    string? Photo,
    string? Position,
    string? PrizeNameZhCn,
    string? FullNameZh, 
    string? DepartmentNameZhCn)
{
    public static ResultViewDto From(DrawResultRow r) => new(
        r.ResultId, r.PrizeId, LocalizedName.Prize(r), r.EmployeeCode, LocalizedName.Person(r), LocalizedName.Department(r),
        VnTime.Format(r.DrawnAt, "HH:mm:ss"), r.BatchId, r.PhotoPath, r.Position, r.PrizeNameZhCn, r.FullNameZh, r.DepartmentNameZhCn);
}

public record ParticipantViewDto(string Code, string Name, string? Department, string Status, string? Prize, string? Photo, string? Position, string? FullNameZh, string? DepartmentNameZhCn);

/// <param name="RequestId">
/// Mã lượt quay do màn chiếu tạo, gửi lại y nguyên khi thử lại sau lỗi mạng.
/// Server dùng làm batch_id: nếu lượt này đã được ghi thì trả lại kết quả cũ, không quay thêm.
/// </param>
public record DrawRequest(int PrizeId, Guid? RequestId = null);

public record DrawResponse(Guid BatchId, IReadOnlyList<ResultViewDto> Winners, int Won, int Quantity);

public record ApiError(string Message);
