import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  HelpCircle,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import {
  DUPLICATE_LABELS,
  STATUS_LABELS,
  VALIDATION_LABELS,
} from '../services/api.js';

/**
 * Clean unboxed semantic status text (follows Zero-Pill discipline while
 * pairing explicit text and icon for accessible color-blind clarity).
 */
export function WorkflowStatus({ status }) {
  const label = STATUS_LABELS[status] || status || 'Unknown';
  switch (status) {
    case 'approved':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          {label}
        </span>
      );
    case 'flagged':
    case 'extraction_failed':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-400 whitespace-nowrap">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
          {label}
        </span>
      );
    case 'rejected':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-300/90 whitespace-nowrap">
          <XCircle className="h-3.5 w-3.5 shrink-0" />
          {label}
        </span>
      );
    case 'manual_review':
    case 'pending_verification':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300 whitespace-nowrap">
          <Clock className="h-3.5 w-3.5 shrink-0" />
          {label}
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-300 whitespace-nowrap">
          <Clock className="h-3.5 w-3.5 shrink-0" />
          {label}
        </span>
      );
  }
}

export function ValidationStatus({ status }) {
  const label = VALIDATION_LABELS[status] || status || 'Pending';
  switch (status) {
    case 'passed':
    case 'PASSED':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          {label}
        </span>
      );
    case 'warning':
    case 'WARNING':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300 whitespace-nowrap">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {label}
        </span>
      );
    case 'failed':
    case 'FAILED':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-400 whitespace-nowrap">
          <XCircle className="h-3.5 w-3.5 shrink-0" />
          {label}
        </span>
      );
    case 'NOT_VERIFIABLE':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 whitespace-nowrap">
          <HelpCircle className="h-3.5 w-3.5 shrink-0" />
          {label}
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 whitespace-nowrap">
          <Clock className="h-3.5 w-3.5 shrink-0" />
          {label}
        </span>
      );
}
}

export function DuplicateStatus({ status }) {
  const label = DUPLICATE_LABELS[status] || status || 'Pending';
  switch (status) {
    case 'clear':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-400 whitespace-nowrap">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          {label}
        </span>
      );
    case 'potential_duplicate':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300 whitespace-nowrap">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {label}
        </span>
      );
    case 'exact_duplicate':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-400 whitespace-nowrap">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
          {label}
        </span>
      );
    default:
      return (
        <span className="text-xs font-medium text-slate-400 whitespace-nowrap">
          {label}
        </span>
      );
  }
}
