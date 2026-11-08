import { notFound } from 'next/navigation';

/** Sends every unknown path to the translated not-found page. */
export default function CatchAll() {
  notFound();
}
