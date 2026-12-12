/** Traduz mensagens comuns do Supabase para português claro. */
export function ptError(err: unknown): string {
  const msg =
    typeof err === "string"
      ? err
      : err && typeof err === "object" && "message" in err
        ? String((err as { message: unknown }).message)
        : "";
  const m = msg.toLowerCase();
  if (m.includes("invalid login credentials")) return "E-mail ou senha incorretos.";
  if (m.includes("email not confirmed")) return "Confirme seu e-mail antes de entrar. Veja sua caixa de entrada.";
  if (m.includes("user already registered")) return "Já existe uma conta com este e-mail. Entre ou recupere a senha.";
  if (m.includes("password should be at least")) return "A senha precisa ter pelo menos 8 caracteres.";
  if (m.includes("weak password") || m.includes("weak_password")) return "Senha fraca. Use letras, números e pelo menos 8 caracteres.";
  if (m.includes("rate limit") || m.includes("too many")) return "Muitas tentativas. Espere um minuto e tente de novo.";
  if (m.includes("same password") || m.includes("different from the old")) return "A nova senha precisa ser diferente da atual.";
  if (m.includes("failed to fetch") || m.includes("network")) return "Sem conexão. Verifique a internet e tente de novo.";
  if (m.includes("expired") || m.includes("otp")) return "Este link expirou. Peça um novo.";
  if (m.includes("duplicate key") || m.includes("23505")) return "Isso já existe.";
  if (m.includes("row-level security") || m.includes("42501")) return "Você não tem permissão para fazer isso.";
  return msg || "Algo deu errado. Tente de novo.";
}
