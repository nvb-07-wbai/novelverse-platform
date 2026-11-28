import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SafeMarkdown, renderSafeMarkdown } from './SafeMarkdown.js';

describe('SafeMarkdown (SEC-20)', () => {
  it('escapes raw HTML tags and strips dangerous attributes/protocols', () => {
    const html = renderSafeMarkdown(
      '# Tiêu đề\n\n<script>alert(1)</script>\n\n[click](javascript:alert(1))\n\n**an toàn**',
    );
    expect(html).not.toContain('<script');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('<h1>Tiêu đề</h1>');
    expect(html).toContain('<strong>an toàn</strong>');
  });

  it('renders sanitized markup inside DOM without script execution', () => {
    const { container } = render(<SafeMarkdown content={'<img src=x onerror=alert(1)>'} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>');
  });
});
