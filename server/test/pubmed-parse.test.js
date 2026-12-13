import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArticles } from '../src/sources/pubmed.js';

test('PubMed parsing takes the first three authors and stays fast on very large records', () => {
  const authors = Array.from({ length: 400 }, (_, i) => (i % 5 === 0 ? `<Author ValidYN="Y"><CollectiveName>Group ${i}</CollectiveName></Author>` : `<Author ValidYN="Y"><LastName>Name${i}</LastName><ForeName>F</ForeName><Initials>F${i}</Initials></Author>`)).join('');
  const refs = '<Reference><Citation>Some cited paper. Author A, Author B.</Citation></Reference>'.repeat(3000);
  const one = `<PubmedArticle><MedlineCitation><PMID Version="1">123</PMID><Article><Journal><Title>J</Title><JournalIssue><PubDate><Year>2024</Year></PubDate></JournalIssue></Journal><ArticleTitle>T</ArticleTitle><AuthorList CompleteYN="Y">${authors}</AuthorList></Article></MedlineCitation><PubmedData><ReferenceList>${refs}</ReferenceList></PubmedData></PubmedArticle>`;
  const started = Date.now();
  const out = parseArticles(one.repeat(20));
  assert.ok(Date.now() - started < 2000, `took ${Date.now() - started} ms`);
  assert.equal(out.length, 20);
  assert.equal(out[0].authorString, 'Name1 F1, Name2 F2, Name3 F3 et al.');
});
