// Turning one page or all of them.
import type { PageTurn, PdfPageView } from "../../contracts";

export const turnOf = ({ turn, pageTurns }: PdfPageView, page: number): PageTurn => pageTurns.find((own) => own.page === page)?.turn ?? turn;

const next = (turn: PageTurn, by: 90 | -90) => ((turn + by + 360) % 360) as PageTurn;

/** A page back to how the others are has no turn of its own. */
export function turnPage(view: PdfPageView, page: number, by: 90 | -90): PdfPageView {
  const turn = next(turnOf(view, page), by);
  const others = view.pageTurns.filter((own) => own.page !== page);
  const pageTurns = turn === view.turn ? others : [...others, { page, turn }].sort((a, b) => a.page - b.page);
  return { ...view, pageTurns };
}

/** All of them end up like the page on screen. */
export function turnAll(view: PdfPageView, page: number, by: 90 | -90): PdfPageView {
  return { ...view, turn: next(turnOf(view, page), by), pageTurns: [] };
}
