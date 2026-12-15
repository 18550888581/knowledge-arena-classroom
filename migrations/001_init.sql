CREATE TABLE classes (
  class_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  cohort TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE students (
  student_id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(class_id),
  student_no TEXT NOT NULL,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (class_id, student_no)
);

CREATE TABLE subjects (
  subject_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE knowledge_points (
  knowledge_point_id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL REFERENCES subjects(subject_id),
  name TEXT,
  source TEXT
);

CREATE TABLE questions (
  question_id TEXT PRIMARY KEY,
  subject_id TEXT NOT NULL REFERENCES subjects(subject_id),
  created_at INTEGER NOT NULL
);

CREATE TABLE question_versions (
  question_id TEXT NOT NULL REFERENCES questions(question_id),
  revision INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('single_choice', 'true_false')),
  difficulty TEXT NOT NULL DEFAULT 'basic',
  stem TEXT NOT NULL,
  options_json TEXT NOT NULL,
  correct_option_id TEXT NOT NULL,
  explanation TEXT NOT NULL,
  curriculum_json TEXT,
  source_json TEXT,
  review_status TEXT NOT NULL DEFAULT 'draft',
  enabled INTEGER NOT NULL DEFAULT 0,
  voided INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (question_id, revision)
);

CREATE TABLE question_knowledge_points (
  question_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  knowledge_point_id TEXT NOT NULL,
  PRIMARY KEY (question_id, revision, knowledge_point_id),
  FOREIGN KEY (question_id, revision) REFERENCES question_versions(question_id, revision)
);

CREATE TABLE arena_sessions (
  arena_session_id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(class_id),
  started_at INTEGER NOT NULL,
  ended_at INTEGER
);

CREATE TABLE matches (
  match_id TEXT PRIMARY KEY,
  class_id TEXT NOT NULL REFERENCES classes(class_id),
  mode TEXT NOT NULL CHECK (mode IN ('pk', 'solo_campaign', 'solo_timed', 'solo_review')),
  classification TEXT CHECK (classification IN ('same', 'cross')),
  status TEXT NOT NULL CHECK (status IN ('in_progress', 'finished', 'aborted', 'interrupted')),
  arena_session_id TEXT REFERENCES arena_sessions(arena_session_id),
  started_at INTEGER NOT NULL,
  ended_at INTEGER,
  duration_ms INTEGER,
  rule_version TEXT NOT NULL,
  rule_config_json TEXT NOT NULL,
  end_reason TEXT,
  winner_side TEXT,
  result_json TEXT,
  settled INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX matches_status ON matches(status);

CREATE TABLE match_participants (
  match_id TEXT NOT NULL REFERENCES matches(match_id),
  side TEXT NOT NULL CHECK (side IN ('A', 'B')),
  student_id TEXT NOT NULL REFERENCES students(student_id),
  selected_subject TEXT NOT NULL,
  hero_id TEXT NOT NULL,
  hero_snapshot_json TEXT NOT NULL,
  initial_hp INTEGER NOT NULL,
  final_hp INTEGER,
  result TEXT CHECK (result IN ('win', 'loss', 'draw')),
  max_streak INTEGER,
  PRIMARY KEY (match_id, side)
);
CREATE INDEX participants_student ON match_participants(student_id);

CREATE TABLE rounds (
  round_id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(match_id),
  round_no INTEGER NOT NULL,
  opened_at INTEGER,
  deadline INTEGER,
  attacker_side TEXT,
  damage INTEGER NOT NULL DEFAULT 0,
  ultimate INTEGER NOT NULL DEFAULT 0,
  interrupted INTEGER NOT NULL DEFAULT 0,
  UNIQUE (match_id, round_no)
);

CREATE TABLE answer_records (
  answer_id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL REFERENCES matches(match_id),
  round_id TEXT NOT NULL,
  round_no INTEGER NOT NULL,
  side TEXT NOT NULL,
  student_id TEXT NOT NULL REFERENCES students(student_id),
  subject_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  snapshot_json TEXT NOT NULL,
  selected_option_id TEXT,
  correct_option_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('correct', 'wrong', 'unanswered', 'interrupted')),
  unanswered_reason TEXT,
  elapsed_ms INTEGER,
  got_attack INTEGER NOT NULL DEFAULT 0,
  answered_at INTEGER NOT NULL,
  UNIQUE (match_id, round_no, side)
);
CREATE INDEX answers_student ON answer_records(student_id, question_id);
CREATE INDEX answers_match ON answer_records(match_id);

CREATE TABLE app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
