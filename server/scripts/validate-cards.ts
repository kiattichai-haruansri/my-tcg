import cards from '../../shared/cards.json';
import { validateCardsCatalog } from '../validateCards';

const issues = validateCardsCatalog(cards as any);
for (const issue of issues) {
    const tag = issue.level === 'error' ? 'ERROR' : 'WARN';
    console.log(`[${tag}] ${issue.cardId ?? '-'}: ${issue.message}`);
}

if (issues.some((i) => i.level === 'error')) {
    process.exit(1);
}