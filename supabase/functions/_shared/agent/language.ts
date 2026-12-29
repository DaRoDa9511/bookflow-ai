// Small, deterministic helpers about what the customer wrote. They back up the prompt
// rules that a small model can miss: reply language and explicit confirmation.

export type Lang = "es" | "en";

const EN = new Set(
  "hi hello hey the my is are you your i'd i'm would like want book booking appointment haircut please thanks thank when what which do does can could tomorrow today afternoon morning yes works work cancel confirm reschedule with for and any first name".split(
    " ",
  ),
);
const ES = new Set(
  "hola buenas buenos el la los las mi es son una un quiero quisiera necesito puedo tienen cita corte para por con que cuando donde gracias manana hoy tarde si cancelar confirmar reprogramar me llamo soy primera primero y".split(
    " ",
  ),
);

const plain = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u2019`]/g, "'");

/** Language of the newest message that gives a clear signal (Spanish by default). */
export function detectLanguage(newestFirst: string[]): Lang {
  for (const text of newestFirst) {
    let score = 0;
    for (const w of plain(text).match(/[a-z']+/g) ?? []) {
      if (EN.has(w)) score++;
      if (ES.has(w)) score--;
    }
    if (score !== 0) return score > 0 ? "en" : "es";
  }
  return "es";
}

/**
 * True when the customer's message answers a proposal for ONE time. Picking from a list
 * of options is a choice, not a confirmation, so the bot still has to summarize it.
 */
export function isConfirmed(lastAssistant: string | null, userText: string): boolean {
  if (!lastAssistant) return false;
  const times = new Set(
    (plain(lastAssistant).match(/\b\d{1,2}[:.]\d{2}\b|\b\d{1,2}\s?[ap]\.?\s?m\b/g) ?? []).map((t) =>
      t.replace(/[\s.]/g, "").replace(/^0/, ""),
    ),
  );
  if (times.size === 1) return true;
  const yes =
    /^\W*(yes|yep|yeah|sure|ok|okay|confirm\w*|go ahead|si|dale|claro|listo|perfecto|correcto|de acuerdo)\b/;
  return times.size <= 2 && yes.test(plain(userText));
}
