-- Reuse the question IDs and versions from the brief split. Per-match labels and
-- per-answer snapshots remain exactly as recorded.
INSERT OR IGNORE INTO subjects (subject_id, name, enabled) VALUES ('chinese', '语文', 1);
UPDATE subjects SET name = '语文', enabled = 1 WHERE subject_id = 'chinese';
UPDATE questions SET subject_id = 'chinese' WHERE subject_id IN ('classical', 'dictation');
UPDATE knowledge_points SET subject_id = 'chinese' WHERE subject_id IN ('classical', 'dictation');
UPDATE subjects SET enabled = 0 WHERE subject_id IN ('classical', 'dictation');

-- The same passage is covered by MEM-EXAM-4. Keep this practice item in old reviews.
UPDATE question_versions SET enabled = 0 WHERE question_id = 'MEM-PRACT-334F2105A573';
