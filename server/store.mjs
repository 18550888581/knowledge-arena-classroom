// Shared by the Node server and the offline demo. No filesystem or runtime database access here.
export const DEFAULT_CLASS_ID = 'local-class';

export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    try {
      db.exec('ROLLBACK');
    } catch {}
    throw e;
  }
}

export function listStudents(db, { includeInactive = false } = {}) {
  return db
    .prepare(`SELECT student_id AS id, class_id AS classId, student_no AS no, name, active FROM students ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY student_no`)
    .all()
    .map((s) => ({ ...s, active: !!s.active }));
}

/** 当前可用于出题的题目：每题取最新版本，且须启用、已审核、未作废。 */
export function listPlayableQuestions(db, subjectId) {
  const rows = db
    .prepare(
      `SELECT qv.*, q.subject_id FROM question_versions qv JOIN questions q USING (question_id)
       JOIN classroom_questions USING (question_id)
       WHERE qv.revision = (SELECT MAX(revision) FROM question_versions x WHERE x.question_id = qv.question_id)
         AND qv.enabled = 1 AND qv.voided = 0 AND qv.review_status <> 'draft' ${subjectId ? 'AND q.subject_id = ?' : ''}
       ORDER BY qv.question_id`
    )
    .all(...(subjectId ? [subjectId] : []));
  return rows.map((r) => ({
    id: r.question_id,
    revision: r.revision,
    subjectId: r.subject_id,
    type: r.type,
    stem: r.stem,
    options: JSON.parse(r.options_json),
    correctOptionId: r.correct_option_id,
    explanation: r.explanation,
    reviewStatus: r.review_status
  }));
}
