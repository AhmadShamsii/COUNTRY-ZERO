import { christmasJan7Page } from '../pages-lib/seasonal';
import { html } from '../pages-lib/quiz';

/** Seasonal answer page: countries with a Christmas public holiday on 7 January. */
export const onRequestGet = () => html(christmasJan7Page());
