import { AdvocateDetailClient } from './AdvocateDetailClient';

export function generateStaticParams() {
  return [{ id: '_' }];
}

export default function UserAdvocateDetailPage() {
  return <AdvocateDetailClient />;
}
