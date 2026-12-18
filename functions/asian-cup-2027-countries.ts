import { asianCupPage } from "../pages-lib/events";
import { html } from "../pages-lib/quiz";

/** Tournament page: the 24 countries of the 2027 AFC Asian Cup. */
export const onRequestGet = () => html(asianCupPage());
