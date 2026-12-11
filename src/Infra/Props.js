/** Props: Script Properties (secrets live only here, never in code/State/logs). */
const Props = (() => {
  const KEYS = ['TELEGRAM_BOT_TOKEN', 'OPENAI_API_KEY', 'WEBHOOK_KEY', 'ALLOWED_CHAT_ID'];
  function get(name) { return PropertiesService.getScriptProperties().getProperty(name) || ''; }
  function set(name, value) { PropertiesService.getScriptProperties().setProperty(name, String(value)); }
  /** Names of required properties that are still empty. */
  function missing() { return KEYS.filter((k) => !get(k)); }
  return { get, set, missing, KEYS };
})();
