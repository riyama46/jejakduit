/**
 * Flow VoiceEntry (APP_FLOW): Telegram voice -> OpenAI transcription (id) -> TextEntry step 4+.
 * source=voice, raw_input=transcript, tg_file_id=voice file; ConfirmCard starts with the transcript.
 */
const VoiceEntry = (() => {
  const MSG = () => (typeof Messages !== 'undefined' ? Messages : require('../Messages.js').Messages);
  const TE = () => (typeof TextEntry !== 'undefined' ? TextEntry : require('./TextEntry.js').TextEntry);
  const D = () => (typeof DateWib !== 'undefined' ? DateWib : require('../Core/DateWib.js').DateWib);
  const MAX_SECONDS = 120;

  /** msg = {update_id, chat_id, message_id, date, voice:{file_id, duration}} */
  function handle(msg, deps) {
    const v = msg.voice || {};
    if (Number(v.duration || 0) > MAX_SECONDS) { deps.tg.send(msg.chat_id, MSG().voiceTooLong()); return { status: 'done' }; }
    const ctx = deps.store.context();
    const monthKey = 'llm_calls_' + D().ymd(deps.now()).slice(0, 7);
    if (Number(ctx.state[monthKey] || 0) >= Number(ctx.state.llm_monthly_cap || 1500)) {
      deps.tg.send(msg.chat_id, MSG().quotaReached());
      return { status: 'done' };
    }
    let transcript;
    try {
      deps.tg.typing(msg.chat_id);
      const blob = deps.tg.download(v.file_id);
      transcript = String(deps.ai.transcribe(blob, { model: ctx.state.stt_model }) || '').replace(/\s+/g, ' ').trim();
      deps.store.bumpCounter(monthKey);
    } catch (e) {
      deps.store.logError('VoiceEntry', e.kind || 'openai_error', e.message, msg.update_id, {});
      deps.tg.send(msg.chat_id, MSG().llmFailed());
      return { status: 'error', error: e.message };
    }
    if (!transcript) { deps.tg.send(msg.chat_id, MSG().voiceEmpty()); return { status: 'done' }; }
    return TE().handle({
      update_id: msg.update_id, chat_id: msg.chat_id, message_id: msg.message_id, date: msg.date,
      reply_ids: msg.reply_ids, text: transcript, source: 'voice', file_id: v.file_id, heading: MSG().voiceHeading(transcript).text,
    }, deps);
  }

  return { handle, MAX_SECONDS };
})();

if (typeof module !== 'undefined') module.exports = { VoiceEntry };
