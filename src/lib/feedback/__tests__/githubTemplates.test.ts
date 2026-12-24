import { describe, expect, it } from 'vitest';
import {
  buildGitHubIssuePayload,
  buildGitHubIssueUrl,
  FEEDBACK_PRIVACY_NOTICE,
  GITHUB_NEW_ISSUE_URL,
  GITHUB_VOTING_ISSUES_URL,
} from '../githubTemplates';

describe('L2a Feedback Center GitHub templates', () => {
  it('builds bug report payload with optional steps and technical environment', () => {
    const payload = buildGitHubIssuePayload({
      kind: 'bug',
      title: 'Halaman terakhir EPUB terpotong',
      description: 'Saat membuka bab terakhir di viewport sempit, tombol lanjut tidak terlihat.',
      stepsToReproduce: '1. Buka EPUB\n2. Lompat ke bab terakhir',
      includeTechnicalEnv: true,
      technicalEnv: {
        appVersion: '0.1.0',
        viewport: '390x844',
        platform: 'Android',
      },
    });

    expect(payload.labels).toEqual(['bug']);
    expect(payload.title).toBe('[Bug] Halaman terakhir EPUB terpotong');
    expect(payload.body).toContain('### Ringkasan');
    expect(payload.body).toContain('### Langkah Reproduksi');
    expect(payload.body).toContain('### Lingkungan Teknis (Opsional)');
    expect(payload.body).toContain('- Versi Aplikasi: 0.1.0');
    expect(payload.body).toContain('- Ukuran Layar: 390x844');
    expect(payload.body).toContain('- Platform: Android');
  });

  it('builds feature request payload without technical environment when unchecked', () => {
    const payload = buildGitHubIssuePayload({
      kind: 'feature',
      title: 'Dukungan pintasan cepat daftar isi',
      description: 'Ingin bisa membuka daftar isi dengan satu tombol dari toolbar.',
      includeTechnicalEnv: false,
      technicalEnv: {
        viewport: 'Secret-Should-Not-Appear',
      },
    });

    expect(payload.labels).toEqual(['enhancement']);
    expect(payload.title).toBe('[Fitur] Dukungan pintasan cepat daftar isi');
    expect(payload.body).toContain('### Ringkasan');
    expect(payload.body).not.toContain('Lingkungan Teknis');
    expect(payload.body).not.toContain('Secret-Should-Not-Appear');
  });

  it('clamps reading experience rating to 1..5', () => {
    const low = buildGitHubIssuePayload({
      kind: 'experience',
      title: 'Pengalaman baca di HP',
      description: 'Animasi lipatan terasa halus.',
      rating: 0,
      includeTechnicalEnv: false,
    });
    const high = buildGitHubIssuePayload({
      kind: 'experience',
      title: 'Sangat nyaman',
      description: 'Tema sepia enak dibaca malam hari.',
      rating: 99,
      includeTechnicalEnv: false,
    });

    expect(low.labels).toEqual(['feedback']);
    expect(low.body).toContain('**Penilaian Pengalaman Membaca:** 1/5');
    expect(high.body).toContain('**Penilaian Pengalaman Membaca:** 5/5');
  });

  it('constructs a valid pre-filled GitHub issue URL and exposes voting URL & public notice', () => {
    const payload = buildGitHubIssuePayload({
      kind: 'bug',
      title: 'Tes URL',
      description: 'Deskripsi uji lokal tanpa mengirim ke GitHub.',
      includeTechnicalEnv: false,
    });
    const url = buildGitHubIssueUrl(payload);
    const parsed = new URL(url);

    expect(url.startsWith(GITHUB_NEW_ISSUE_URL)).toBe(true);
    expect(parsed.searchParams.get('title')).toBe('[Bug] Tes URL');
    expect(parsed.searchParams.get('labels')).toBe('bug');
    expect(parsed.searchParams.get('body')).toContain('Deskripsi uji lokal');
    expect(GITHUB_VOTING_ISSUES_URL).toContain('reactions-%2B1-desc');
    expect(FEEDBACK_PRIVACY_NOTICE).toContain('publik di GitHub');
    expect(FEEDBACK_PRIVACY_NOTICE).toContain('akun GitHub');
  });
});
