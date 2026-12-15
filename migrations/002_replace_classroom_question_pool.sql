-- Retire the 600 IDs shipped by V1.0. Match history and question revisions stay queryable.
UPDATE question_versions
SET enabled = 0
WHERE question_id IN (
  SELECT question_id FROM questions
  WHERE (
    (subject_id = 'physics' AND question_id GLOB 'PHY-[0-9][0-9][0-9][0-9]')
    OR (subject_id = 'chinese' AND question_id GLOB 'CHN-[0-9][0-9][0-9][0-9]')
    OR (subject_id = 'english' AND question_id GLOB 'ENG-[0-9][0-9][0-9][0-9]')
  ) AND CAST(SUBSTR(question_id, 5) AS INTEGER) BETWEEN 1 AND 200
);

UPDATE subjects SET enabled = 0 WHERE subject_id = 'chinese';
