import { LETTERS, letterPage } from "../../pages-lib/letters";
import { html } from "../../pages-lib/quiz";

/** /countries-that-start-with/<a-z>. Anything else goes to the index (301). */
export const onRequestGet = (ctx: { params: { letter: string } }) => {
  const l = String(ctx.params.letter ?? "").toLowerCase();
  if (!LETTERS.includes(l))
    return new Response(null, {
      status: 301,
      headers: { location: "/countries-that-start-with" },
    });
  return html(letterPage(l));
};
