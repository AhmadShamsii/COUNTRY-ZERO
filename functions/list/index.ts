import { listIndexPage } from '../../pages-lib/lists';
import { html } from '../../pages-lib/quiz';

/** /list: every country list page. */
export const onRequestGet = () => html(listIndexPage());
