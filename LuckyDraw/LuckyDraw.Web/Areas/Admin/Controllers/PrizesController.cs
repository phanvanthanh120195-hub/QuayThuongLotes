using LuckyDraw.Web.Data;
using LuckyDraw.Web.Data.Repositories;
using LuckyDraw.Web.Models.Entities;
using LuckyDraw.Web.Models.ViewModels;
using LuckyDraw.Web.Services;
using Microsoft.AspNetCore.Mvc;

namespace LuckyDraw.Web.Areas.Admin.Controllers;

/// <summary>
/// Giải thưởng. Một giải có thể là:
///   • giải thường – quay trực tiếp;
///   • giải nhóm (IsGroup, vd. Giải 7) – không quay, chứa các giải con 7.1, 7.2… quay lần lượt theo thứ tự;
///   • giải con (ParentId) – nhập ngay trong form của giải nhóm (phần thưởng, số lượng, ảnh…);
///     thâm niên và kiểu quay dùng chung của nhóm.
/// </summary>
public class PrizesController : AdminControllerBase
{
    private readonly PrizeRepository _prizes;

    public PrizesController(PrizeRepository prizes)
    {
        _prizes = prizes;
    }

    public async Task<IActionResult> Index()
    {
        var ev = await WorkingEventAsync();
        if (ev is null) return NoEvent();
        ViewBag.Event = ev;
        return View(await _prizes.ListByEventAsync(ev.EventId));
    }

    [HttpGet]
    public async Task<IActionResult> Create(int? parentId)
    {
        var ev = await WorkingEventAsync();
        if (ev is null) return NoEvent();
        // Giải con được thêm / sửa ngay trong form của giải nhóm
        if (parentId is int pid) return RedirectToAction(nameof(Edit), new { id = pid });
        return View("Form", new PrizeFormModel());
    }

    [HttpPost]
    public async Task<IActionResult> Create(PrizeFormModel model)
    {
        var ev = await WorkingEventAsync();
        if (ev is null) return NoEvent();
        PrepareSubs(model, Array.Empty<Prize>());
        if (!ModelState.IsValid) return View("Form", model);

        var prize = new Prize { EventId = ev.EventId };
        Apply(model, prize);

        var id = await _prizes.InsertAsync(prize);
        prize.PrizeId = id;
        await SaveSubsAsync(model, prize, Array.Empty<Prize>());
        await Audit.LogAsync(AuditActions.PrizeCreate, ev.EventId, "prize", id,
            new { prize.NameVi, prize.Quantity, prize.IsGroup, subs = model.Subs.Count });
        await Realtime.ConfigChanged(ev.EventId);
        Success(L["Đã thêm giải thưởng."]);
        return RedirectToAction(nameof(Index));
    }

    [HttpGet]
    public async Task<IActionResult> Edit(int id)
    {
        var ev = await WorkingEventAsync();
        if (ev is null) return NoEvent();
        var p = (await _prizes.ListByEventAsync(ev.EventId)).FirstOrDefault(x => x.PrizeId == id);
        if (p is null) return NotFound();
        // Giải con → mở form của giải nhóm chứa nó
        if (p.ParentId is int pid) return RedirectToAction(nameof(Edit), new { id = pid });
        return View("Form", PrizeFormModel.From(p));
    }

    [HttpPost]
    public async Task<IActionResult> Edit(int id, PrizeFormModel model)
    {
        var ev = await WorkingEventAsync();
        if (ev is null) return NoEvent();
        var prize = (await _prizes.ListByEventAsync(ev.EventId)).FirstOrDefault(x => x.PrizeId == id);
        if (prize is null) return NotFound();
        if (prize.ParentId is int pid) return RedirectToAction(nameof(Edit), new { id = pid });

        // Số đã trúng lấy từ DB, không tin giá trị form gửi lên
        model.PrizeId = id;
        model.WonCount = prize.WonCount;
        var oldSubs = prize.Children.ToList();
        foreach (var sub in model.Subs)
            sub.WonCount = oldSubs.FirstOrDefault(c => c.PrizeId == sub.PrizeId)?.WonCount ?? 0;
        ModelState.Clear();
        TryValidateModel(model);
        PrepareSubs(model, oldSubs);
        // Chuyển giải nhóm về Một giải: xoá luôn các giải con (form đã hỏi xác nhận), trừ khi giải con đã có người trúng
        if (!model.IsGroup)
            foreach (var won in oldSubs.Where(c => c.WonCount > 0))
                ModelState.AddModelError(nameof(model.IsGroup), L["Giải con “{0}” đã có người trúng nên không chuyển về Một giải được.", won.NameVi]);
        if (!prize.IsGroup && model.IsGroup && prize.WonCount > 0)
            ModelState.AddModelError(nameof(model.IsGroup), L["Giải đã có người trúng nên không chuyển thành giải nhóm được."]);
        if (!ModelState.IsValid) return View("Form", model);

        try
        {
            if (!model.IsGroup)
                foreach (var sub in oldSubs)
                    await _prizes.DeleteAsync(ev.EventId, sub.PrizeId);
            Apply(model, prize);
            await _prizes.UpdateAsync(prize);
            await SaveSubsAsync(model, prize, oldSubs);
        }
        catch (Exception ex) when (PgErrors.Is(ex, PgErrors.ForeignKeyViolation))
        {
            Error(L["Giải đã có kết quả quay (kể cả đã xoá) nên không xoá được. Hãy tắt giải thay vì xoá."]);
            return RedirectToAction(nameof(Edit), new { id });
        }
        await Audit.LogAsync(AuditActions.PrizeUpdate, ev.EventId, "prize", id,
            new { prize.NameVi, prize.Quantity, prize.DrawPerTurn, prize.IsGroup, subs = model.Subs.Count });
        await Realtime.ConfigChanged(ev.EventId);
        Success(L["Đã lưu giải thưởng."]);
        return RedirectToAction(nameof(Index));
    }

    /// <summary>Nút Lên / Xuống: đổi chỗ với giải liền kề CÙNG CẤP (cùng nhóm, hoặc cùng là giải ngoài nhóm).</summary>
    [HttpPost]
    public async Task<IActionResult> Move(int id, int direction)
    {
        var ev = await WorkingEventAsync();
        if (ev is null) return NoEvent();
        var all = await _prizes.ListByEventAsync(ev.EventId);
        var me = all.FirstOrDefault(p => p.PrizeId == id);
        if (me is null) return RedirectToAction(nameof(Index));
        var ids = all.Where(p => p.ParentId == me.ParentId).Select(p => p.PrizeId).ToList();
        var i = ids.IndexOf(id);
        var j = i + (direction < 0 ? -1 : 1);
        if (i >= 0 && j >= 0 && j < ids.Count)
        {
            (ids[i], ids[j]) = (ids[j], ids[i]);
            await _prizes.ReorderAsync(ev.EventId, ids);
            await Audit.LogAsync(AuditActions.PrizeReorder, ev.EventId, "prize", id, new { order = ids });
            await Realtime.ConfigChanged(ev.EventId);
        }
        return RedirectToAction(nameof(Index));
    }

    /// <summary>
    /// Kéo thả sắp xếp ở danh sách giải (admin.js, data-sortable): nhận id các giải NGOÀI NHÓM (giải thường + giải nhóm)
    /// theo thứ tự mới – giải con đi theo nhóm của nó. Phải đúng bộ giải (không thiếu, không thừa, không trùng) mới lưu.
    /// </summary>
    [HttpPost("/admin/prizes/reorder")]
    public async Task<IActionResult> Reorder([FromBody] int[]? ids)
    {
        var ev = await WorkingEventAsync();
        if (ev is null) return BadRequest(new { ok = false, error = L["Chưa có sự kiện nào. Hãy tạo sự kiện trước."].Value });
        var current = (await _prizes.ListByEventAsync(ev.EventId)).Where(p => p.ParentId is null).Select(p => p.PrizeId).ToList();
        if (ids is null || ids.Length != current.Count || ids.Distinct().Count() != ids.Length || !ids.All(current.Contains))
            return BadRequest(new { ok = false, error = L["Danh sách giải đã thay đổi, hãy tải lại trang."].Value });
        if (!ids.SequenceEqual(current))
        {
            await _prizes.ReorderAsync(ev.EventId, ids);
            await Audit.LogAsync(AuditActions.PrizeReorder, ev.EventId, "prize", null, new { order = ids });
            await Realtime.ConfigChanged(ev.EventId);
        }
        return Ok(new { ok = true });
    }

    [HttpPost]
    public async Task<IActionResult> ToggleActive(int id)
    {
        var ev = await WorkingEventAsync();
        if (ev is null) return NoEvent();
        var p = await _prizes.GetAsync(ev.EventId, id);
        if (p is null) return NotFound();
        // Giải con của nhóm đang tắt: không cho bật / tắt riêng (nút đã khoá ở danh sách)
        if (p.ParentId is int gid && await _prizes.GetAsync(ev.EventId, gid) is { IsActive: false })
        {
            Error(L["Nhóm giải đang tắt. Bật nhóm trước rồi mới bật / tắt giải con."]);
            return RedirectToAction(nameof(Index));
        }
        await _prizes.SetActiveAsync(ev.EventId, id, !p.IsActive);
        await Audit.LogAsync(AuditActions.PrizeUpdate, ev.EventId, "prize", id, new { isActive = !p.IsActive });
        await Realtime.ConfigChanged(ev.EventId);
        return RedirectToAction(nameof(Index));
    }

    [HttpPost]
    public async Task<IActionResult> Delete(int id)
    {
        var ev = await WorkingEventAsync();
        if (ev is null) return NoEvent();
        var p = await _prizes.GetAsync(ev.EventId, id);
        if (p is null) return NotFound();
        try
        {
            // Xoá giải nhóm thì DB xoá luôn các giải con (ON DELETE CASCADE); giải con đã có kết quả thì bị chặn như dưới
            await _prizes.DeleteAsync(ev.EventId, id);
        }
        catch (Exception ex) when (PgErrors.Is(ex, PgErrors.ForeignKeyViolation))
        {
            Error(L["Giải đã có kết quả quay (kể cả đã xoá) nên không xoá được. Hãy tắt giải thay vì xoá."]);
            return RedirectToAction(nameof(Index));
        }
        await Audit.LogAsync(AuditActions.PrizeDelete, ev.EventId, "prize", id, new { p.NameVi, p.IsGroup });
        await Realtime.ConfigChanged(ev.EventId);
        Success(L["Đã xoá giải thưởng."]);
        return RedirectToAction(nameof(Index));
    }

    /// <summary>
    /// Kiểm tra danh sách giải con gửi lên. Giải thường: bỏ qua phần giải con. Giải nhóm: id giải con phải thuộc nhóm này,
    /// giải con đã có người trúng thì không được bỏ ra khỏi danh sách.
    /// </summary>
    private void PrepareSubs(PrizeFormModel model, IReadOnlyList<Prize> oldSubs)
    {
        if (!model.IsGroup)
        {
            foreach (var key in ModelState.Keys.Where(k => k.StartsWith("Subs[", StringComparison.Ordinal)).ToList())
                ModelState.Remove(key);
            model.Subs.Clear();
            return;
        }
        // Giải nhóm không quay: ô Số lượng / Mỗi lượt bị ẩn (giá trị có thể là 0 = tổng giải con) – không kiểm tra, lưu 1/1
        ModelState.Remove(nameof(model.Quantity));
        ModelState.Remove(nameof(model.DrawPerTurn));
        model.Quantity = 1;
        model.DrawPerTurn = 1;
        var posted = model.Subs.Where(x => x.PrizeId != 0).Select(x => x.PrizeId).ToList();
        if (posted.Distinct().Count() != posted.Count || posted.Any(pid => oldSubs.All(c => c.PrizeId != pid)))
            ModelState.AddModelError(nameof(model.Subs), L["Nhóm giải không hợp lệ."]);
        foreach (var gone in oldSubs.Where(c => !posted.Contains(c.PrizeId) && c.WonCount > 0))
            ModelState.AddModelError(nameof(model.Subs), L["Giải con “{0}” đã có người trúng nên không xoá được. Hãy tắt giải con thay vì xoá.", gone.NameVi]);
    }

    /// <summary>Lưu giải con theo thứ tự trong form: sửa giải cũ, thêm giải mới, xoá giải bị bỏ ra.</summary>
    private async Task SaveSubsAsync(PrizeFormModel model, Prize group, IReadOnlyList<Prize> oldSubs)
    {
        if (!group.IsGroup) return;
        var order = new List<int>();
        foreach (var s in model.Subs)
        {
            var child = oldSubs.FirstOrDefault(c => c.PrizeId == s.PrizeId && s.PrizeId != 0)
                        ?? new Prize { EventId = group.EventId };
            child.ParentId = group.PrizeId;
            child.IsGroup = false;
            child.NameVi = s.NameVi.Trim();
            child.NameZhTw = Clean(s.NameZhTw);
            child.NameZhCn = Clean(s.NameZhCn);
            child.NameEn = Clean(s.NameEn);
            child.Quantity = s.Quantity;
            child.DrawPerTurn = s.DrawPerTurn;
            child.IsActive = s.IsActive;
            child.ImagePath = ImagePathInput.Normalize(s.ImagePath, ImagePathInput.PrizeFolder);
            // Dùng chung của giải nhóm: thâm niên, kiểu quay
            child.MinSeniorityMonths = group.MinSeniorityMonths;
            child.MaxSeniorityMonths = group.MaxSeniorityMonths;
            child.DrawType = group.DrawType;
            child.SpinSeconds = group.SpinSeconds;
            child.StopSeconds = group.StopSeconds;
            if (child.PrizeId == 0) child.PrizeId = await _prizes.InsertAsync(child);
            else await _prizes.UpdateAsync(child);
            order.Add(child.PrizeId);
        }
        await _prizes.ReorderAsync(group.EventId, order);
        foreach (var gone in oldSubs.Where(c => !order.Contains(c.PrizeId)))
            await _prizes.DeleteAsync(group.EventId, gone.PrizeId);
    }

    private static string? Clean(string? s) => string.IsNullOrWhiteSpace(s) ? null : s.Trim();

    private static void Apply(PrizeFormModel m, Prize p)
    {
        p.NameVi = m.NameVi.Trim();
        p.NameZhTw = Clean(m.NameZhTw);
        p.NameZhCn = Clean(m.NameZhCn);
        p.NameEn = Clean(m.NameEn);
        p.IsGroup = m.IsGroup;
        p.ParentId = null;
        // Giải nhóm không quay: ô số lượng bị ẩn trên form nhưng vẫn gửi giá trị cũ / mặc định, lưu lại như thường
        p.Quantity = m.Quantity;
        p.DrawPerTurn = m.DrawPerTurn;
        p.DrawType = m.DrawType;
        p.SpinSeconds = m.SpinSeconds;
        p.StopSeconds = m.StopSeconds;
        p.MinSeniorityMonths = m.MinSeniorityMonths;
        p.MaxSeniorityMonths = m.MaxSeniorityMonths;
        p.IsActive = m.IsActive;
        // Đường dẫn ảnh nhập tay (nhiều giải có thể dùng chung) nên không tự xoá file khi đổi / xoá giải
        p.ImagePath = ImagePathInput.Normalize(m.ImagePath, ImagePathInput.PrizeFolder);
        p.RewardVi = Clean(m.RewardVi);
        p.RewardZhTw = Clean(m.RewardZhTw);
        p.RewardZhCn = Clean(m.RewardZhCn);
        p.RewardEn = Clean(m.RewardEn);
        // Giải nhóm không có phần thưởng / ảnh riêng (đã ẩn trên form) – mỗi giải con tự có
        if (p.IsGroup) p.ImagePath = p.RewardVi = p.RewardZhTw = p.RewardZhCn = p.RewardEn = null;
    }
}
