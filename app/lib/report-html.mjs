// An evaluation report as a formatted page fragment. Raw HTML in it stays text.
import MarkdownIt from 'markdown-it';

const parser = new MarkdownIt({ html: false, linkify: true, breaks: true });
parser.renderer.rules.link_open = (tokens, i, options, env, self) => {
  tokens[i].attrSet('target', '_blank');
  tokens[i].attrSet('rel', 'noopener noreferrer');
  return self.renderToken(tokens, i, options);
};
parser.renderer.rules.table_open = () => '<div class="table"><table>';
parser.renderer.rules.table_close = () => '</table></div>';
// The page's security policy blocks inline styles, such as table column alignment.
export const reportHtml = (markdown) => parser.render(markdown).replace(/ style="text-align:[a-z]+"/g, '');
