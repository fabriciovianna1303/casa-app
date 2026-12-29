/**
 * Cópia da última tela no aparelho: a página abre na hora com o que viu da última vez e atualiza por trás.
 * Chave sempre com o id da casa; tudo com prefixo "casa:tela:" (apagado ao sair da conta).
 */
const PREFIX = "casa:tela:";

export function readScreen<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeScreen<T>(key: string, value: T) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // cheio ou bloqueado: segue sem cópia
  }
}

export function removeScreen(key: string) {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {}
}

export const SCREEN_PREFIX = PREFIX;
