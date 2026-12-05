import type { Metadata } from 'next';
import { BoardView } from '../../components/board-view';

export const metadata: Metadata = { title: 'Board · Portfolio Analyzer' };

export default function BoardPage() {
  return <BoardView />;
}
