-- =====================================================================
-- LuckyDraw – 06_draw_weight.sql
-- Tỉ lệ trúng theo thâm niên (cấu hình theo sự kiện, Admin › Sự kiện › Sửa).
-- Lưu ở cột event.draw_json, vd:
--   {"enabled":true,"tiers":[{"fromMonths":0,"percent":20},{"fromMonths":6,"percent":30},{"fromMonths":12,"percent":50}]}
-- Mỗi % là phần cơ hội của CẢ NHÓM thâm niên trong mỗi lần rút 1 người (tổng 100%).
-- Chỉ server đọc cột này khi quay – màn chiếu không nhận được.
-- Chạy được nhiều lần, không mất dữ liệu. PHẢI chạy trước khi dùng bản app có tính năng này
-- (thiếu cột thì nút quay báo lỗi).
-- =====================================================================
ALTER TABLE luckydraw.event
    ADD COLUMN IF NOT EXISTS draw_json JSONB NOT NULL DEFAULT '{}'::jsonb;

SELECT column_name, data_type FROM information_schema.columns
WHERE table_schema = 'luckydraw' AND table_name = 'event' AND column_name = 'draw_json';
