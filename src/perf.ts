import { listSessions } from './tmux.js';

const run = async () => {
  const iterations = 20;
  const start = performance.now();
  for (let i = 0; i < iterations; i += 1) {
    await listSessions();
  }
  const end = performance.now();
  const avg = (end - start) / iterations;
  process.stdout.write(`平均获取会话耗时: ${avg.toFixed(2)}ms\n`);
};

run().catch((err) => {
  process.stderr.write(`性能测试失败: ${String(err)}\n`);
  process.exit(1);
});
