-- A local pack is a set of IDs. Empty selection restores only bundled questions.
CREATE TABLE classroom_selection (
  question_id TEXT PRIMARY KEY REFERENCES questions(question_id)
);
CREATE VIEW classroom_questions AS
  SELECT question_id FROM questions
  WHERE (NOT EXISTS (SELECT 1 FROM classroom_selection) AND question_id NOT GLOB 'LOCAL-*')
     OR question_id IN (SELECT question_id FROM classroom_selection);
