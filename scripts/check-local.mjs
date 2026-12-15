// 仅输出汇总信息，避免让真实名单进入 AI 对话或日志。
import { ACTIVE_SUBJECTS } from '../server/subjects.mjs';

const base = 'http://127.0.0.1:' + Number(process.env.PORT ?? 8196);
try {
  const get = async path => {
    const response = await fetch(base + path, { signal: AbortSignal.timeout(5000), redirect: 'error' });
    if (!response.ok) throw new Error('访问失败 ' + path);
    return response;
  };
  const health = await (await get('/api/health')).json();
  const { students, pool, subjects } = await (await get('/api/classroom')).json();
  const page = await (await get('/')).text();
  if (!health.ok || !page.includes('知识峡谷') || !subjects?.length) throw new Error('前端或题库尚未就绪');
  console.log('服务正常', base, '在读人数', students, pool === 'local' ? '本班题库' : '内置高中题库');
  console.log(subjects.map(s => (ACTIVE_SUBJECTS.find(t => t.id === s.subject)?.name ?? s.subject) + ' ' + s.count + ' 题').join('  '));
} catch (error) {
  console.error('请先启动知识峡谷并检查端口', base, error.message);
  process.exitCode = 1;
}
