/** Loop simples de agendamento: envia campanhas agendadas e executa automações vencidas. */
export function createScheduler({ campaigns, automations, intervalMs, logger = console }) {
  let timer = null;
  let running = false;

  async function tick() {
    if (running) return { skipped: true };
    running = true;
    try {
      const sentCampaigns = await campaigns.sendDueScheduled();
      const executedRuns = await automations.processDueRuns();
      return { sentCampaigns, executedRuns };
    } catch (err) {
      logger.error('[scheduler]', err);
      return { error: err.message };
    } finally {
      running = false;
    }
  }

  return {
    tick,
    start() {
      timer ??= setInterval(tick, intervalMs);
      timer.unref?.();
    },
    stop() {
      clearInterval(timer);
      timer = null;
    },
  };
}
