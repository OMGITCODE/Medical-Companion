"use client";

import { startTransition, type FormEvent } from "react";

/**
 * React 19 resets a <form action={...}> after every submission, which wipes what the
 * user typed when validation fails. Submitting through onSubmit keeps the values.
 */
export function useKeepValuesSubmit(dispatch: (fd: FormData) => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => dispatch(fd));
  };
}
