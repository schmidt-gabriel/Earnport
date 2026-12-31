import { parseBrokerCsv, parseStatementCsv } from "./account";
import { parseCardCsv } from "./card";
import { parseCompanyCsv } from "./companyAccount";

// What the files of public/exemplos hold (a test keeps them equal) and how each is read.
export const EXAMPLES = {
  "exemplo-conta.csv": {
    parse: parseStatementCsv,
    text: `Data;Hora;Descricao;Valor;Saldo
02/03/2026;09:15:00;Pix recebido de Exemplo cliente;500,00;1.500,00
02/03/2026;09:16:00;Pix enviado para Exemplo mercado;-35,90;1.464,10
02/03/2026;09:16:00;Pagamento de Exemplo energia;-120,00;1.344,10
`,
  },
  "exemplo-conta-cnpj.csv": {
    parse: parseCompanyCsv,
    text: `Data,Lançamento,Descrição,Entrada,Saída,Saldo do dia
02/03/2026,Pix,Pix recebido - Exemplo cliente,"R$ 1.800,00",-,"R$ 1.680,00"
02/03/2026,Pix,Pix enviado - Exemplo fornecedor,-,"R$ 120,00","R$ 1.680,00"
03/03/2026,Boleto,Boleto pago - Exemplo internet,-,"R$ 99,90","-R$ 99,90"
`,
  },
  "exemplo-cartao.csv": {
    parse: parseCardCsv,
    text: `Data;Estabelecimento;Portador;Valor;Parcela
05/03/2026;EXEMPLO MERCADO;EXEMPLO;R$ 35,90;-
06/03/2026;EXEMPLO LOJA;EXEMPLO;R$ 1.120,00;2 de 6
07/03/2026;EXEMPLO ESTORNO;EXEMPLO;-R$ 20,00;-
`,
  },
  "exemplo-conta-investimento.csv": {
    parse: parseBrokerCsv,
    text: `Liquidação;Lançamento;Valor (R$);Saldo (R$)
02/03/2026;TED RECEBIDA EXEMPLO;1.000,00;1.000,00
02/03/2026;COMPRA CDB EXEMPLO;-900,00;100,00
03/03/2026;TAXA EXEMPLO;-10,50;89,50
`,
  },
};
export type ExampleFile = keyof typeof EXAMPLES;

// Imported rows cannot be deleted in the app, so an example sent back as it was downloaded,
// or as part of it, is refused. With any other row the file is the user's.
export function refuseExample(name: ExampleFile, rows: object[]) {
  const { parse, text } = EXAMPLES[name];
  const example = new Set(parse(text).map((row) => JSON.stringify(row)));
  if (rows.length && rows.every((row) => example.has(JSON.stringify(row)))) {
    throw new Error("Este é o arquivo de exemplo. Envie o do seu banco.");
  }
}
