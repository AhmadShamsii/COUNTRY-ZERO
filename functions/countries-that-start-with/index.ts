import { lettersIndexPage } from "../../pages-lib/letters";
import { html } from "../../pages-lib/quiz";

/** /countries-that-start-with: A-Z index of the letter pages. */
export const onRequestGet = () => html(lettersIndexPage());
