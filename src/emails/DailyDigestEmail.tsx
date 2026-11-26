import * as React from 'react';
import {
  Body,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Link,
  Preview,
  Section,
  Text,
} from '@react-email/components';

export interface DigestPostItem {
  id: string;
  title: string;
  url: string;
  author: string | null;
  publishedAt: string;
  summary: string | null;
}

export interface DigestSourceGroup {
  sourceId: string;
  sourceName: string;
  sourceSiteUrl: string;
  posts: DigestPostItem[];
}

export interface DigestCandidateItem {
  id: string;
  domain: string;
  samplePostUrl: string;
  sampleTitle: string | null;
  mentionCount: number;
  foundViaSourceName: string | null;
}

export interface DailyDigestEmailProps {
  editionDate: string;
  sourceGroups: DigestSourceGroup[];
  candidates?: DigestCandidateItem[];
}

function formatPostTimestamp(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return isoDate;
  }
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

export function DailyDigestEmail({
  editionDate,
  sourceGroups,
  candidates = [],
}: DailyDigestEmailProps) {
  const totalPosts = sourceGroups.reduce(
    (sum, group) => sum + group.posts.length,
    0
  );
  const topCandidates = candidates.slice(0, 3);
  const previewText = `${totalPosts} new ${
    totalPosts === 1 ? 'dispatch' : 'dispatches'
  } from ${sourceGroups.map((g) => g.sourceName).join(', ')}`;

  return (
    <Html lang="en">
      <Head />
      <Preview>{previewText}</Preview>
      <Body style={styles.body}>
        <Container style={styles.container}>
          <Section style={styles.ornamentBar}>
            <Text style={styles.ornamentText}>
              ◆ &nbsp; ROCK THE WESTERN WORLD · PERSONAL DISPATCH &nbsp; ◆
            </Text>
          </Section>

          <Section style={styles.inner}>
            <Section style={styles.masthead}>
              <Text style={styles.kicker}>DAILY EDITORIAL DIGEST</Text>
              <Heading as="h1" style={styles.editionTitle}>
                {editionDate}
              </Heading>
              <Text style={styles.editionMeta}>
                {totalPosts} {totalPosts === 1 ? 'article' : 'articles'} across{' '}
                {sourceGroups.length}{' '}
                {sourceGroups.length === 1 ? 'source' : 'sources'}
              </Text>
            </Section>

            <Hr style={styles.heavyRule} />

            {sourceGroups.map((group, groupIndex) => (
              <Section
                key={group.sourceId}
                style={
                  groupIndex === 0
                    ? styles.sourceGroupFirst
                    : styles.sourceGroup
                }
              >
                <Section style={styles.sourceHeader}>
                  <Link
                    href={group.sourceSiteUrl}
                    style={styles.sourceTitleLink}
                  >
                    {group.sourceName}
                  </Link>
                  <Text style={styles.sourceCount}>
                    {group.posts.length}{' '}
                    {group.posts.length === 1 ? 'post' : 'posts'}
                  </Text>
                </Section>

                {group.posts.map((post, postIndex) => (
                  <Section
                    key={post.id}
                    style={
                      postIndex === group.posts.length - 1
                        ? styles.postCardLast
                        : styles.postCard
                    }
                  >
                    <Heading as="h2" style={styles.postTitle}>
                      <Link href={post.url} style={styles.postTitleLink}>
                        {post.title}
                      </Link>
                    </Heading>

                    <Text style={styles.postMeta}>
                      {post.author ? `${post.author} · ` : ''}
                      {formatPostTimestamp(post.publishedAt)}
                    </Text>

                    {post.summary ? (
                      <Text style={styles.postExcerpt}>{post.summary}</Text>
                    ) : null}

                    <Text style={styles.readLinkWrap}>
                      <Link href={post.url} style={styles.readLink}>
                        Read original dispatch →
                      </Link>
                    </Text>
                  </Section>
                ))}

                {groupIndex < sourceGroups.length - 1 && (
                  <Hr style={styles.groupRule} />
                )}
              </Section>
            ))}

            {topCandidates.length > 0 && (
              <>
                <Hr style={styles.heavyRuleCompact} />
                <Section style={styles.radarSection}>
                  <Text style={styles.radarKicker}>DISCOVERY RADAR</Text>
                  <Text style={styles.radarSubheading}>
                    External blogs linked most frequently by your VIP writers
                  </Text>

                  {topCandidates.map((candidate, index) => (
                    <Section
                      key={candidate.id}
                      style={
                        index === topCandidates.length - 1
                          ? styles.candidateRowLast
                          : styles.candidateRow
                      }
                    >
                      <Text style={styles.candidateDomainLine}>
                        <Link
                          href={candidate.samplePostUrl}
                          style={styles.candidateDomainLink}
                        >
                          {candidate.domain}
                        </Link>
                        <span style={styles.candidateMentions}>
                          {' '}
                          · {candidate.mentionCount}{' '}
                          {candidate.mentionCount === 1
                            ? 'mention'
                            : 'mentions'}
                        </span>
                      </Text>

                      {candidate.sampleTitle ? (
                        <Text style={styles.candidateSample}>
                          “{candidate.sampleTitle}”
                          {candidate.foundViaSourceName
                            ? ` — spotted via ${candidate.foundViaSourceName}`
                            : ''}
                        </Text>
                      ) : candidate.foundViaSourceName ? (
                        <Text style={styles.candidateSample}>
                          Spotted via {candidate.foundViaSourceName}
                        </Text>
                      ) : null}
                    </Section>
                  ))}
                </Section>
              </>
            )}

            <Hr style={styles.footerRule} />

            <Section style={styles.footer}>
              <Text style={styles.footerText}>
                Rock The Western World · Personal Dispatch &amp; Discovery
                Reader · Chronological, distraction-free reading.
              </Text>
            </Section>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

const styles: Record<string, React.CSSProperties> = {
  body: {
    backgroundColor: '#F3EFEA',
    margin: 0,
    padding: '28px 12px',
    fontFamily: 'Georgia, "Times New Roman", Times, serif',
    color: '#1C1917',
  },
  container: {
    maxWidth: '620px',
    margin: '0 auto',
    backgroundColor: '#FAF8F5',
    border: '2px solid #1C1917',
  },
  ornamentBar: {
    backgroundColor: '#1C1917',
    padding: '8px 16px',
    textAlign: 'center',
  },
  ornamentText: {
    color: '#D4AF37',
    fontFamily: 'Georgia, "Times New Roman", serif',
    fontSize: '10px',
    fontWeight: 700,
    letterSpacing: '0.22em',
    textTransform: 'uppercase',
    margin: 0,
  },
  inner: {
    padding: '28px 32px 24px',
  },
  masthead: {
    marginBottom: '16px',
  },
  kicker: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
    fontSize: '11px',
    fontWeight: 700,
    letterSpacing: '0.18em',
    textTransform: 'uppercase',
    color: '#B45309',
    margin: '0 0 6px',
  },
  editionTitle: {
    fontFamily: 'Georgia, "Times New Roman", Times, serif',
    fontSize: '26px',
    lineHeight: '1.2',
    fontWeight: 700,
    color: '#1C1917',
    margin: '0 0 6px',
  },
  editionMeta: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
    fontSize: '13px',
    color: '#66615C',
    margin: 0,
  },
  heavyRule: {
    border: 'none',
    borderTop: '2px solid #1C1917',
    margin: '0 0 24px',
  },
  heavyRuleCompact: {
    border: 'none',
    borderTop: '2px solid #1C1917',
    margin: '28px 0 20px',
  },
  groupRule: {
    border: 'none',
    borderTop: '1px solid #DDD5C7',
    margin: '24px 0',
  },
  footerRule: {
    border: 'none',
    borderTop: '1px solid #DDD5C7',
    margin: '28px 0 16px',
  },
  sourceGroupFirst: {
    margin: 0,
  },
  sourceGroup: {
    margin: 0,
  },
  sourceHeader: {
    borderBottom: '1px solid #1C1917',
    paddingBottom: '6px',
    marginBottom: '16px',
  },
  sourceTitleLink: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
    fontSize: '13px',
    fontWeight: 700,
    letterSpacing: '0.1em',
    textTransform: 'uppercase',
    color: '#1C1917',
    textDecoration: 'none',
  },
  sourceCount: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
    fontSize: '11px',
    color: '#78716C',
    margin: '2px 0 0',
  },
  postCard: {
    paddingBottom: '18px',
    marginBottom: '18px',
    borderBottom: '1px solid #EDE7DC',
  },
  postCardLast: {
    paddingBottom: '4px',
    marginBottom: 0,
  },
  postTitle: {
    fontFamily: 'Georgia, "Times New Roman", Times, serif',
    fontSize: '19px',
    lineHeight: '1.3',
    fontWeight: 700,
    color: '#1C1917',
    margin: '0 0 4px',
  },
  postTitleLink: {
    color: '#1C1917',
    textDecoration: 'none',
  },
  postMeta: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
    fontSize: '12px',
    color: '#78716C',
    margin: '0 0 8px',
  },
  postExcerpt: {
    fontFamily: 'Georgia, "Times New Roman", Times, serif',
    fontSize: '15px',
    lineHeight: '1.65',
    color: '#292524',
    margin: '0 0 8px',
  },
  readLinkWrap: {
    margin: 0,
  },
  readLink: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
    fontSize: '12px',
    fontWeight: 700,
    color: '#1E40AF',
    textDecoration: 'underline',
  },
  radarSection: {
    backgroundColor: '#F2ECE1',
    border: '1px solid #DDD5C7',
    padding: '18px 20px',
  },
  radarKicker: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
    fontSize: '11px',
    fontWeight: 700,
    letterSpacing: '0.16em',
    textTransform: 'uppercase',
    color: '#B45309',
    margin: '0 0 4px',
  },
  radarSubheading: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
    fontSize: '12px',
    color: '#57534E',
    margin: '0 0 14px',
  },
  candidateRow: {
    paddingBottom: '10px',
    marginBottom: '10px',
    borderBottom: '1px solid #DDD5C7',
  },
  candidateRowLast: {
    paddingBottom: 0,
    marginBottom: 0,
  },
  candidateDomainLine: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
    fontSize: '13px',
    margin: '0 0 3px',
  },
  candidateDomainLink: {
    fontWeight: 700,
    color: '#1E40AF',
    textDecoration: 'underline',
  },
  candidateMentions: {
    color: '#57534E',
  },
  candidateSample: {
    fontFamily: 'Georgia, "Times New Roman", Times, serif',
    fontSize: '13px',
    lineHeight: '1.45',
    color: '#44403C',
    margin: 0,
  },
  footer: {
    margin: 0,
  },
  footerText: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
    fontSize: '11px',
    color: '#78716C',
    margin: 0,
  },
};

export default DailyDigestEmail;
