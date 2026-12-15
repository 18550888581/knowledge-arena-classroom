import { useEffect, useState } from 'react';
import { api, type RecordAnswer, type RecordDetail } from '../../api';
import { subjectMeta } from '../../domain/heroes';
import type { Student } from '../../domain/types';
import { mmss } from './BattleParts';
import { Icon } from './Icon';
import { DuelReplay, replayData } from './DuelReplay';
import { RetryMistakes } from './RetryMistakes';
import { Dialog } from './Overlays';

const RESPONSE = { correct: '答对', wrong: '答错', unanswered: '未作答', interrupted: '已中断' };
const REASON = { timeout: '单题超时', followup_expired: '补答超时', match_end: '比赛结束', time_up: '训练计时结束' };

function AnswerReview({ answer, expanded }: { answer: RecordAnswer; expanded?: boolean }) {
  const { question: q, selectedOptionId: selected, reason } = answer;
  return (
    <details className="review-answer" open={expanded}>
      <summary>
        <span className="review-no">{answer.roundNo}</span>
        <strong>{q.stem}</strong>
        <span className={`review-status ${answer.status}`}>{RESPONSE[answer.status]}{reason ? ` · ${REASON[reason]}` : ''}</span>
        <Icon name="down" size={18} />
      </summary>
      <div className="review-answer-body">
        <div className="review-note">
          <span>{subjectMeta(q.subjectId).name}</span>
          <span>{answer.elapsedMs === null ? '作答用时 —' : `作答用时 ${(answer.elapsedMs / 1000).toFixed(1)} 秒`}</span>
          {answer.voided && <span>该版本已作废</span>}
        </div>
        <ol className="review-options">
          {q.options.map((option, index) => (
            <li key={option.id} className={option.id === q.correctOptionId ? 'right' : option.id === selected ? 'wrong' : ''}>
              <span className="option-letter">{'ABCD'[index]}</span><span>{option.text}</span>
              <span className="option-verdict">{option.id === selected ? '本人选择' : ''}{option.id === q.correctOptionId ? `${option.id === selected ? ' · ' : ''}正确答案` : ''}</span>
            </li>
          ))}
        </ol>
        <p className="review-explain"><b>解析</b> {q.explanation}</p>
      </div>
    </details>
  );
}

type Load = { id: string; attempt: number; detail: RecordDetail } | { id: string; attempt: number; error: string };

export function RecordReview({ matchId, students, onClose, replay = false }: { matchId: string; students: Student[]; onClose: () => void; replay?: boolean }) {
  const [showReplay, setShowReplay] = useState(replay);
  const [frame, setFrame] = useState(1);
  const [studentId, setStudentId] = useState(students[0].id);
  const [attempt, setAttempt] = useState(0);
  const [load, setLoad] = useState<Load | null>(null);
  const [missedOnly, setMissedOnly] = useState(false);
  useEffect(() => {
    const request = new AbortController();
    api.recordDetail(studentId, matchId, request.signal)
      .then((detail) => { if (!request.signal.aborted) setLoad({ id: studentId, attempt, detail }); })
      .catch((error: Error) => { if (!request.signal.aborted) setLoad({ id: studentId, attempt, error: error.message }); });
    return () => request.abort();
  }, [studentId, matchId, attempt]);

  const current = load?.id === studentId && load.attempt === attempt ? load : null;
  const detail = current && 'detail' in current ? current.detail : null;
  const answers = detail?.answers.filter((answer) => !missedOnly || answer.status !== 'correct') ?? [];
  const duration = detail?.record.durationMs;
  const student = students.find(s => s.id === studentId)!;
  const trace = detail && replayData(detail, student.name);
  const selected = trace && showReplay ? Math.min(frame, trace.frames.length - 1) : null;
  const selectedAnswer = selected && detail ? detail.answers.find(a => a.roundNo === selected) : null;
  const title = selected !== null ? '战局回放' : '逐题复盘';
  const example = import.meta.env.MODE === 'demo' && matchId === 'demo-comeback';
  return (
    <Dialog title={example ? '虚拟示例 · ' + title : title} className={`review-dialog ${selected !== null ? 'with-trace' : ''}`} onClose={onClose}>
      <div className="review-toolbar">
        <div className="review-people">
          {students.length > 1 ? students.map((s) => <button key={s.id} className="btn" aria-pressed={s.id === studentId} onClick={() => setStudentId(s.id)}>{s.name}</button>) : <strong>{students[0].name}</strong>}
        </div>
        {detail && <>
          <span><Icon name="timer" size={20} />{duration == null ? '—' : mmss(duration)}</span>
          {trace && <button className="btn" onClick={() => setShowReplay(!showReplay)}><Icon name={showReplay ? 'book' : 'chart'} />{showReplay ? '逐题列表' : '战局回放'}</button>}
          {selected === null && <label><input type="checkbox" checked={missedOnly} onChange={(event) => setMissedOnly(event.target.checked)} />只看错题和未作答</label>}
          <RetryMistakes student={student} heroId={detail.record.heroId} attempts={detail.answers} />
        </>}
      </div>
      {trace && selected !== null && <DuelReplay data={trace} index={selected} select={setFrame} />}
      <div className="review-list" key={`${studentId}/${attempt}/${selected}`}>
        {!current ? <p role="status">正在读取作答…</p> : 'error' in current ? (
          <div className="review-message"><p>{current.error}</p><button className="btn" onClick={() => setAttempt((n) => n + 1)}>重试</button></div>
        ) : selected !== null ? selectedAnswer ? <AnswerReview answer={selectedAnswer} expanded /> :
          <p className="review-message">拖动进度条、点击折线图或按播放键，查看每一回合的作答和解析。</p>
        : answers.length ? answers.map((answer) => <AnswerReview key={answer.roundNo} answer={answer} />) : (
          <p className="review-message">{missedOnly ? '本局没有错题或未作答题' : '本局暂无逐题记录'}</p>
        )}
      </div>
    </Dialog>
  );
}
