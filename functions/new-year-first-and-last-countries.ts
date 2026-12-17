import { newYearPage } from '../pages-lib/seasonal';
import { html } from '../pages-lib/quiz';

/** Seasonal answer page: the first and last places to reach the New Year. */
export const onRequestGet = () => html(newYearPage());
