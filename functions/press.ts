import { pressPage } from '../pages-lib/press';
import { html } from '../pages-lib/quiz';

/** /press: press kit with facts, screenshots, GIF and logo (files in public/press-kit/). */
export const onRequestGet = () => html(pressPage());
