-- =====================================================================
-- LuckyDraw – 07_prize_group.sql
-- Giải có nhiều giải con (vd. Giải 7 → 7.1 Xe máy điện, 7.2 Tivi, 7.3 Robot hút bụi).
--   is_group = TRUE : giải nhóm – không quay, chỉ giữ tên / phần thưởng chính / ảnh / điều kiện thâm niên.
--   parent_id       : giải con thuộc nhóm nào. Giải con có đủ thông tin như giải thường (tên, phần thưởng,
--                     số lượng, số người mỗi lượt, kiểu quay, ảnh…), chỉ dùng chung thâm niên của nhóm.
-- Màn chiếu quay lần lượt các giải con theo thứ tự sắp xếp trong admin.
-- Chạy được nhiều lần, không mất dữ liệu giải / kết quả. PHẢI chạy trước khi dùng bản app có tính năng này.
-- =====================================================================

-- Dọn bản thử "danh sách quà" (07_prize_item.sql) nếu đã lỡ chạy – bảng này chưa được app dùng
DROP INDEX IF EXISTS luckydraw.ux_draw_result_item;
ALTER TABLE luckydraw.draw_result DROP COLUMN IF EXISTS item_id;
DROP TABLE IF EXISTS luckydraw.prize_item;

ALTER TABLE luckydraw.prize
    ADD COLUMN IF NOT EXISTS parent_id INT,
    ADD COLUMN IF NOT EXISTS is_group  BOOLEAN NOT NULL DEFAULT FALSE;

-- Giải con phải thuộc nhóm của CÙNG sự kiện. Xoá nhóm → xoá giải con (giải con đã có kết quả thì DB chặn như giải thường).
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_prize_parent') THEN
        ALTER TABLE luckydraw.prize
            ADD CONSTRAINT fk_prize_parent FOREIGN KEY (parent_id, event_id)
                REFERENCES luckydraw.prize (prize_id, event_id) ON DELETE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_prize_group') THEN
        -- Giải nhóm không thuộc nhóm khác (chỉ 1 cấp)
        ALTER TABLE luckydraw.prize
            ADD CONSTRAINT ck_prize_group CHECK (NOT (is_group AND parent_id IS NOT NULL));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS ix_prize_parent ON luckydraw.prize (parent_id) WHERE parent_id IS NOT NULL;

SELECT column_name, data_type FROM information_schema.columns
WHERE table_schema = 'luckydraw' AND table_name = 'prize' AND column_name IN ('parent_id', 'is_group')
ORDER BY column_name;
