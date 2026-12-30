// Testes da lógica pura da escala (src/escala.ts) — a conta que
// não pode errar para os +60 colegas. Rodar: npm test
// (Node >= 22 executa TypeScript direto, sem dependência nova.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MODELOS, modeloPorId, idPersonalizada, ehPersonalizada,
  cicloTotal, totais, infoDoDia, diasAteFolga, diasAteTrabalho,
  parseData, somarDias, isoDe, type Escala,
} from '../src/escala.ts';

const padrao: Escala = { nome: 'Teste', modelo: 'ambev', etapa: 0, dataInicio: '2026-12-01' };

test('modelo padrão: ciclo de 32 dias, 23 trabalho + 9 folga', () => {
  const m = modeloPorId('ambev');
  assert.equal(cicloTotal(m), 32);
  assert.deepEqual(totais(m), { trabalho: 23, folga: 9 });
});

test('6x2: trabalha 6, folga 2, volta a trabalhar', () => {
  for (let d = 0; d < 6; d++) {
    assert.equal(infoDoDia(padrao, somarDias(parseData('2026-12-01'), d)).trabalhando, true, `dia ${d}`);
  }
  assert.equal(infoDoDia(padrao, parseData('2026-12-07')).trabalhando, false);
  assert.equal(infoDoDia(padrao, parseData('2026-12-08')).trabalhando, false);
  assert.equal(infoDoDia(padrao, parseData('2026-12-09')).trabalhando, true);
});

test('etapa desloca o ciclo (etapa 3 = semana 5x3)', () => {
  const e: Escala = { ...padrao, etapa: 3 };
  const info = infoDoDia(e, parseData('2026-12-01'));
  assert.equal(info.blocoIndex, 3);
  assert.equal(info.totalTrecho, 5);
  assert.equal(infoDoDia(e, parseData('2026-12-06')).trabalhando, false);
  assert.equal(infoDoDia(e, parseData('2026-12-08')).trabalhando, false);
  assert.equal(infoDoDia(e, parseData('2026-12-09')).trabalhando, true);
});

test('antes da data de início o ciclo anda para trás sem quebrar', () => {
  const info = infoDoDia(padrao, parseData('2026-11-30'));
  assert.equal(info.posicaoCiclo, 32); // último dia do ciclo anterior
  assert.equal(info.trabalhando, false); // 3ª folga do 5x3
});

test('ciclo repete a cada 32 dias', () => {
  const a = infoDoDia(padrao, parseData('2026-12-05'));
  const b = infoDoDia(padrao, somarDias(parseData('2026-12-05'), 32));
  assert.equal(a.trabalhando, b.trabalhando);
  assert.equal(a.posicaoCiclo, b.posicaoCiclo);
});

test('virada de ano e ano bissexto', () => {
  const e: Escala = { nome: 'T', modelo: '5x2', etapa: 0, dataInicio: '2026-12-28' };
  assert.equal(infoDoDia(e, parseData('2027-01-01')).trabalhando, true); // 5º dia
  assert.equal(infoDoDia(e, parseData('2027-01-02')).trabalhando, false);
  const b: Escala = { nome: 'T', modelo: '6x1', etapa: 0, dataInicio: '2028-02-24' };
  assert.equal(infoDoDia(b, parseData('2028-02-29')).trabalhando, true); // 6º dia
  assert.equal(infoDoDia(b, parseData('2028-03-01')).trabalhando, false);
});

test('12x36 alterna dia sim, dia não', () => {
  const e: Escala = { nome: 'T', modelo: '12x36', etapa: 0, dataInicio: '2026-12-01' };
  assert.equal(infoDoDia(e, parseData('2026-12-01')).trabalhando, true);
  assert.equal(infoDoDia(e, parseData('2026-12-02')).trabalhando, false);
  assert.equal(infoDoDia(e, parseData('2026-12-03')).trabalhando, true);
});

test('personalizada: ida e volta, lixo cai no padrão', () => {
  const id = idPersonalizada([{ trabalho: 4, folga: 3 }, { trabalho: 2, folga: 2 }]);
  assert.equal(ehPersonalizada(id), true);
  const m = modeloPorId(id);
  assert.equal(cicloTotal(m), 11);
  assert.equal(m.blocos[0].rotulo, 'Bloco 1 · 4x3');
  assert.equal(modeloPorId('personalizada:lixo').id, 'ambev');
  assert.equal(modeloPorId('inexistente').id, 'ambev');
});

test('dias até folga/trabalho coerentes com infoDoDia', () => {
  // diasAteFolga usa hoje(); valida a relação, não uma data fixa.
  const ateFolga = diasAteFolga(padrao);
  const ateTrabalho = diasAteTrabalho(padrao);
  assert.ok(ateFolga >= 0 && ateFolga < 32);
  assert.ok(ateTrabalho >= 0 && ateTrabalho < 32);
  assert.ok(ateFolga === 0 || ateTrabalho === 0);
});

test('isoDe/parseData ida e volta', () => {
  assert.equal(isoDe(parseData('2027-01-02')), '2027-01-02');
  assert.equal(MODELOS.length, 4);
});
