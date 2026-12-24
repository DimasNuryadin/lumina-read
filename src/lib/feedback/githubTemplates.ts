export type FeedbackKind = 'bug' | 'feature' | 'experience';

export interface FeedbackDraftInput {
  kind: FeedbackKind;
  title: string;
  description: string;
  stepsToReproduce?: string;
  rating?: number; // 1..5 for experience feedback
  includeTechnicalEnv?: boolean;
  technicalEnv?: {
    appVersion?: string;
    viewport?: string;
    platform?: string;
  };
}

export interface GitHubIssuePayload {
  title: string;
  body: string;
  labels: string[];
}

export const GITHUB_REPO_URL = 'https://github.com/DimasNuryadin/lumina-read';
export const GITHUB_NEW_ISSUE_URL = `${GITHUB_REPO_URL}/issues/new`;
export const GITHUB_VOTING_ISSUES_URL = `${GITHUB_REPO_URL}/issues?q=is%3Aissue+is%3Aopen+sort%3Areactions-%2B1-desc`;

export const FEEDBACK_PRIVACY_NOTICE =
  'Laporan ini bersifat publik di GitHub dan memerlukan akun GitHub untuk mengirim. Isi buku, kutipan, catatan, serta identitas pribadi Anda tidak dilampirkan otomatis.';

/**
 * Builds a structured GitHub Issue payload from user feedback without ever
 * attaching book contents, quotes, or personal identity automatically.
 */
export function buildGitHubIssuePayload(input: FeedbackDraftInput): GitHubIssuePayload {
  const cleanTitle = input.title.trim();
  const cleanDesc = input.description.trim();

  const prefix =
    input.kind === 'bug'
      ? '[Bug]'
      : input.kind === 'feature'
      ? '[Fitur]'
      : '[Pengalaman Membaca]';

  const labels =
    input.kind === 'bug'
      ? ['bug']
      : input.kind === 'feature'
      ? ['enhancement']
      : ['feedback'];

  const lines: string[] = [];

  if (input.kind === 'experience' && typeof input.rating === 'number') {
    const safeRating = Math.min(5, Math.max(1, Math.round(input.rating)));
    lines.push(`**Penilaian Pengalaman Membaca:** ${safeRating}/5`);
    lines.push('');
  }

  lines.push('### Ringkasan');
  lines.push(cleanDesc || '(Belum diisi)');

  if (input.kind === 'bug' && input.stepsToReproduce?.trim()) {
    lines.push('');
    lines.push('### Langkah Reproduksi');
    lines.push(input.stepsToReproduce.trim());
  }

  if (input.includeTechnicalEnv && input.technicalEnv) {
    const envLines: string[] = [];
    if (input.technicalEnv.appVersion) {
      envLines.push(`- Versi Aplikasi: ${input.technicalEnv.appVersion}`);
    }
    if (input.technicalEnv.viewport) {
      envLines.push(`- Ukuran Layar: ${input.technicalEnv.viewport}`);
    }
    if (input.technicalEnv.platform) {
      envLines.push(`- Platform: ${input.technicalEnv.platform}`);
    }
    if (envLines.length > 0) {
      lines.push('');
      lines.push('### Lingkungan Teknis (Opsional)');
      lines.push(...envLines);
    }
  }

  return {
    title: `${prefix} ${cleanTitle || 'Masukan Pengguna'}`,
    body: lines.join('\n'),
    labels,
  };
}

/**
 * Builds a pre-filled GitHub Issues creation URL for external submission after user review.
 */
export function buildGitHubIssueUrl(payload: GitHubIssuePayload): string {
  const params = new URLSearchParams({
    title: payload.title,
    body: payload.body,
    labels: payload.labels.join(','),
  });
  return `${GITHUB_NEW_ISSUE_URL}?${params.toString()}`;
}
