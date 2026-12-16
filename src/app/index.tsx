import { Redirect } from 'expo-router';
import { useAuth } from '@/auth/AuthContext';

export { ErrorScreen as ErrorBoundary } from '@/components/ErrorScreen';

export default function Index() {
  const { showWelcome } = useAuth();
  return <Redirect href={showWelcome ? '/welcome' : '/map'} />;
}
