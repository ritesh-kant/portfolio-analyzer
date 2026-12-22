import type { Metadata } from 'next';
import { ArStrategyPage } from '../../components/ar/ar-strategy-page';
import './ar.css';

export const metadata: Metadata = { title: 'AR Strategy · Portfolio Analyzer' };

export default function Page() {
  return <ArStrategyPage />;
}
