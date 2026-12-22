import type { Metadata } from 'next';
import '../ar/ar.css';
import './ar-review.css';
import { ArAuto } from './ar-auto';

export const metadata: Metadata = { title: 'AR auto · Portfolio Analyzer' };

export default function ArAutoPage() {
  return <ArAuto />;
}
