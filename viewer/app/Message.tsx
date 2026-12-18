'use client';

import { memo } from 'react';
import MarkdownIt from 'markdown-it';
import { katex } from '@mdit/plugin-katex';

const markdown = new MarkdownIt({ html: false, breaks: true })
  .disable('image')
  .use(katex, { delimiters: 'all', mathFence: true, trust: false, throwOnError: false });

markdown.validateLink = href => /^https?:\/\//i.test(href);
markdown.renderer.rules.link_open = (tokens, index, options, _env, renderer) => {
  tokens[index].attrSet('target', '_blank');
  tokens[index].attrSet('rel', 'noreferrer noopener');
  return renderer.renderToken(tokens, index, options);
};
markdown.renderer.rules.table_open = () => '<div class="table-scroll"><table>';
markdown.renderer.rules.table_close = () => '</table></div>';

// Only inject renderer output. Raw HTML and remote image loading are disabled.
export const MessageBody = memo(function MessageBody({ text }: { text: string }) {
  return <div className="message" dangerouslySetInnerHTML={{ __html: markdown.render(text) }} />;
});
