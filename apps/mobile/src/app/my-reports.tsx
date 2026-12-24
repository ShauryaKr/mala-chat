import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { ErrorText } from '@/components/form';
import { Page, pageScroll } from '@/components/page';
import { PageScroll } from '@/components/page-list';
import { REPORT_REASONS } from '@/components/report-sheet';
import { Brand, themed } from '@/constants/brand';
import { useLiveReload } from '@/lib/live';
import { supabase } from '@/lib/supabase';
import { shortAgo } from '@/lib/time';

type Report = {
  report_id: string;
  what: 'person' | 'message' | 'post' | 'comment' | 'story';
  name: string;
  reason: string;
  note: string | null;
  status: 'received' | 'reviewed' | 'action_taken';
  created_at: string;
};

const STATUS: Record<Report['status'], { label: string; color: string }> = themed(() => ({
  received: { label: 'Received', color: Brand.gray },
  reviewed: { label: 'Reviewed', color: Brand.accent },
  action_taken: { label: 'Action taken', color: Brand.good },
}));

/** Reports I sent, and where each one stands. Only my own reports show here. */
export default function MyReportsScreen() {
  const [reports, setReports] = useState<Report[]>();
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error: failed } = await supabase.rpc('my_reports');
    if (failed) return setError('Couldn’t load your reports. Check your internet.');
    setError('');
    setReports(data as Report[]);
  }, []);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );
  useLiveReload(load);

  return (
    <Page title="My reports" back>
      <ErrorText message={error} />
      {reports === undefined ? (
        <ActivityIndicator color={Brand.accent} style={styles.wait} />
      ) : (
        <PageScroll onRefresh={load} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, pageScroll.sheet]}>
          <Text style={styles.hint}>Reports you sent. The other person is never told it was you.</Text>
          {reports.length === 0 ? <Text style={styles.hint}>You haven’t reported anyone.</Text> : null}
          {reports.map((report) => {
            const status = STATUS[report.status] ?? STATUS.received;
            const reason = REPORT_REASONS.find(([value]) => value === report.reason)?.[1] ?? report.reason;
            return (
              <View key={report.what + report.report_id} style={styles.card} accessibilityLabel={`Report about ${report.name}: ${status.label}`}>
                <View style={styles.top}>
                  <Text style={styles.name} numberOfLines={1}>{report.what === 'person' ? report.name : `${{ post: 'Post by', comment: 'Comment by', message: 'Message from', story: 'Story by' }[report.what]} ${report.name}`}</Text>
                  <Text style={[styles.status, { color: status.color }]}>{status.label}</Text>
                </View>
                <Text style={styles.reason}>{reason}</Text>
                {report.note ? <Text style={styles.note}>“{report.note}”</Text> : null}
                <Text style={styles.hint}>{shortAgo(report.created_at)}</Text>
              </View>
            );
          })}
        </PageScroll>
      )}
    </Page>
  );
}

const styles = themed(() => StyleSheet.create({
  wait: { marginTop: 32 },
  content: { gap: 12, paddingTop: 12, paddingBottom: 32 },
  hint: { color: Brand.gray, fontSize: 14 },
  card: { backgroundColor: Brand.surface, borderRadius: 16, padding: 16, gap: 4 },
  top: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  name: { color: Brand.text, fontSize: 16, fontWeight: '600', flex: 1 },
  status: { fontSize: 14, fontWeight: '700' },
  reason: { color: Brand.text, fontSize: 15 },
  note: { color: Brand.silver, fontSize: 14, fontStyle: 'italic' },
}));
