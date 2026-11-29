import { Component, type ErrorInfo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import { colors, fontSize, styles as appStyles } from '../../theme';
import { AppButton } from './AppButton';
import { CollapsibleSection } from './CollapsibleSection';

type Props = { children: ReactNode };
type State = { error: Error | null };

/**
 * Last line of defense for render-time failures. Without this, React unmounts
 * the whole tree and the student sees a white screen with no way to recover.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Alif mobile render error', error, info.componentStack);
  }

  private retry = () => {
    this.setState({ error: null });
  };

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <View style={[appStyles.screen, appStyles.centered]} accessible accessibilityLiveRegion="assertive">
        <View style={[appStyles.card, localStyles.card]}>
          <Text style={appStyles.sectionTitle}>تعذّر تشغيل التطبيق</Text>
          <Text style={appStyles.text}>
            حدث خطأ غير متوقع. جرّب إعادة المحاولة، فإن استمرّ أغلق التطبيق وافتحه مجدداً.
          </Text>
          <CollapsibleSection title="تفاصيل تقنية">
            <Text style={localStyles.details} selectable>
              {this.state.error.message || 'خطأ غير معروف'}
            </Text>
          </CollapsibleSection>
          <AppButton label="إعادة المحاولة" icon="refresh" onPress={this.retry} />
        </View>
      </View>
    );
  }
}

const localStyles = StyleSheet.create({
  card: { width: '100%', maxWidth: 520, gap: 12 },
  details: {
    color: colors.danger,
    fontSize: fontSize.tiny,
    lineHeight: 18,
    textAlign: 'right',
    writingDirection: 'ltr',
  },
});
