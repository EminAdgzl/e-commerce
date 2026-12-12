"use client";

import { startTransition, useActionState } from "react";

/**
 * React, `<form action>` bitince alanları sıfırlar; hata alan müşteri her şeyi baştan yazardı.
 * Bu kanca formu kendisi gönderir, böylece yazılanlar yerinde kalır.
 */
export function useFormAction<S>(fn: (state: Awaited<S>, form: FormData) => S | Promise<S>, initial: Awaited<S>) {
  const [state, action, pending] = useActionState(fn, initial);
  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => action(data));
  };
  return { state, onSubmit, pending };
}
