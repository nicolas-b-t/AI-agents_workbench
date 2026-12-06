import { randomBytes } from 'node:crypto';

function writeSseEvent(res, event) {
  res.write(`id: ${event.seq}\n`);
  res.write(`event: ${event.type}\n`);
  res.write(`data: ${JSON.stringify(event)}\n\n`);
}

/**
 * Single-flight async job coordinator with buffered event replay and SSE fan-out.
 */
export function createJobBroker({ maxReplayEvents = 500 } = {}) {
  let activeJob = null;
  let eventSeq = 0;
  const sseClients = new Set();

  function emitFor(targetJob, event) {
    if (!targetJob || activeJob !== targetJob) return null;
    const indexed = { seq: ++eventSeq, jobId: targetJob.id, ...event };
    targetJob.events.push(indexed);
    for (const client of sseClients) {
      writeSseEvent(client, indexed);
    }
    return indexed;
  }

  return {
    getJob() {
      return activeJob;
    },

    isRunning() {
      return Boolean(activeJob && activeJob.status === 'running');
    },

    start({ kind = 'install' } = {}) {
      if (activeJob && activeJob.status === 'running') {
        const error = new Error('Another task is already running');
        error.code = 'JOB_RUNNING';
        error.status = 409;
        throw error;
      }

      const controller = new AbortController();
      const job = {
        id: randomBytes(6).toString('hex'),
        kind,
        status: 'running',
        events: [],
        result: null,
        error: null,
        controller,
        startedAt: Date.now()
      };
      activeJob = job;

      return {
        job,
        emit: (event) => emitFor(job, event),
        complete: (result, doneEvent) => {
          if (job.status !== 'running') return;
          job.status = 'done';
          job.result = result;
          if (doneEvent) emitFor(job, doneEvent);
        },
        fail: (message) => {
          if (job.status !== 'running') return;
          job.status = 'error';
          job.error = message;
          emitFor(job, { type: 'failed', message });
        },
        cancel: (message = 'Installation cancelled') => {
          if (job.status !== 'running') return;
          job.status = 'cancelled';
          emitFor(job, { type: 'cancelled', message });
        }
      };
    },

    cancel() {
      if (!activeJob || activeJob.status !== 'running') return false;
      activeJob.controller.abort();
      emitFor(activeJob, { type: 'log', level: 'warn', message: 'cancel requested' });
      return true;
    },

    getSnapshot() {
      if (!activeJob) {
        return { status: 'idle', result: null, error: null, events: [] };
      }
      return {
        jobId: activeJob.id,
        kind: activeJob.kind ?? 'install',
        status: activeJob.status,
        result: activeJob.result,
        error: activeJob.error,
        events: activeJob.events.slice(-maxReplayEvents)
      };
    },

    attachSse(req, res) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
      });
      res.write('retry: 2000\n\n');
      const lastId = Number(req.headers['last-event-id'] ?? 0);
      if (activeJob) {
        for (const event of activeJob.events) {
          if (event.seq > lastId) writeSseEvent(res, event);
        }
      }
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
    },

    closeAll() {
      if (activeJob?.status === 'running') activeJob.controller.abort();
      for (const client of sseClients) client.end();
      sseClients.clear();
    }
  };
}
