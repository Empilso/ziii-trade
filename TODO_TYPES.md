# TODO — TypeScript: Remover @ts-ignore

Lista de todos os `@ts-ignore` encontrados no App.tsx para resolver após a refatoração estrutural.

## Ocorrências

| Local | Contexto | Fix sugerido |
|-------|----------|--------------|
| `getMatrixIcon(headerMatrix.timeframes[tf])` | `headerMatrix.timeframes` não tem tipo definido | Adicionar `timeframes: Record<string, string>` no tipo `HeaderMatrix` |
| `getMatrixIcon(matrixData.timeframes[tf])` | Mesmo problema no card inline | Mesmo fix acima |
| `Icons[tool]()` | `Icons` objeto com keys dinâmicas | Tipar como `Record<string, () => JSX.Element>` |
| `<AnalysisTable symbol=... />` | Componente importado mas não definido no arquivo | Verificar se componente existe ou criar |

## Como resolver

```typescript
// Em types.ts — adicionar:
export interface MatrixResult {
  symbol: string;
  price: number;
  score: number;
  timeframes: Record<string, string>; // 'AGULHADA_BUY' | 'AGULHADA_SELL' | 'BUY' | 'SELL' | 'NEUTRAL'
  loading: boolean;
}

// Para Icons — em App.tsx:
const Icons: Record<string, () => JSX.Element> = {
  Cursor: () => <svg ...>,
  // ...
};
```

---
*Atualizar este arquivo conforme os @ts-ignore forem resolvidos*
