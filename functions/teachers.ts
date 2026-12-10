import { html, teachersPage } from '../pages-lib/quiz';

/** /teachers: classroom page with the free printable warm-up pack. */
export const onRequestGet = () => html(teachersPage());
