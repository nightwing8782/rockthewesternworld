import * as React from 'react';
import {
  Body,
  Button,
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

export interface DiscoveryNoteCandidate {
  domain: string;
  samplePostUrl: string;
  sampleTitle?: string | null;
}

export interface InstantAlertEmailProps {
  sourceName: string;
  sourceSiteUrl: string;
  postTitle: string;
  postUrl: string;
  author?: string | null;
  publishedAt: string;
  summary?: string | null;
  newCandidates?: DiscoveryNoteCandidate[];
}

function formatEditorialDate(isoDate: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) {
    return isoDate;
  }
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(date);
}

export function InstantAlertEmail({
  sourceName,
  sourceSiteUrl,
  postTitle,
  postUrl,
  author,
  publishedAt,
  summary,
  newCandidates = [],
}: InstantAlertEmailProps) {
  const formattedDate = formatEditorialDate(publishedAt);
  const previewText = `${sourceName}: ${postTitle}`;

  return (
    <Html lang="en">
      <Head />
      <Preview>{previewText}</Preview>
      <Body style={styles.body}>
        <Container style={styles.container}>
          <Section style={styles.ornamentBar}>
            <Text style={styles.ornamentText}>
              ◆ &nbsp; ROCK THE WESTERN WORLD · INSTANT DISPATCH &nbsp; ◆
            </Text>
          </Section>

          <Section style={styles.inner}>
            <Section style={styles.masthead}>
              <Text style={styles.kicker}>VIP WIRE ALERT</Text>
              <Link href={sourceSiteUrl} style={styles.sourceLink}>
                {sourceName}
              </Link>
            </Section>

            <Hr style={styles.heavyRule} />

            <Section style={styles.articleSection}>
              <Heading as="h1" style={styles.headline}>
                <Link href={postUrl} style={styles.headlineLink}>
                  {postTitle}
                </Link>
              </Heading>

              <Text style={styles.byline}>
                {author ? `By ${author} · ` : ''}
                {formattedDate}
              </Text>

              {summary ? (
                <Text style={styles.summary}>{summary}</Text>
              ) : (
                <Text style={styles.summaryMuted}>
                  A new post has been published. Open the original article to
                  read the full text.
                </Text>
              )}

              <Section style={styles.ctaSection}>
                <Button href={postUrl} style={styles.ctaButton}>
                  Read Full Post →
                </Button>
              </Section>
            </Section>

            {newCandidates.length > 0 && (
              <>
                <Hr style={styles.hairlineRule} />
                <Section style={styles.radarSection}>
                  <Text style={styles.radarHeading}>
                    DISCOVERY RADAR · NEW OUTBOUND LINKS
                  </Text>
                  <Text style={styles.radarIntro}>
                    {sourceName} linked to {newCandidates.length}{' '}
                    {newCandidates.length === 1
                      ? 'external blog'
                      : 'external blogs'}{' '}
                    in this dispatch:
                  </Text>
                  {newCandidates.slice(0, 5).map((candidate) => (
                    <Text key={candidate.domain} style={styles.radarItem}>
                      ◆{' '}
                      <Link
                        href={candidate.samplePostUrl}
                        style={styles.radarLink}
                      >
                        {candidate.domain}
                      </Link>
                      {candidate.sampleTitle ? (
                        <span style={styles.radarSample}>
                          {' '}
                          — {candidate.sampleTitle}
                        </span>
                      ) : null}
                    </Text>
                  ))}
                </Section>
              </>
            )}

            <Hr style={styles.hairlineRule} />

            <Section style={styles.footer}>
              <Text style={styles.footerText}>
                Personal Dispatch &amp; Discovery Reader · Rock The Western
                World · Instant alert for {sourceName}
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
    marginBottom: '14px',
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
  sourceLink: {
    fontFamily: 'Georgia, "Times New Roman", serif',
    fontSize: '16px',
    fontWeight: 700,
    color: '#1C1917',
    textDecoration: 'none',
  },
  heavyRule: {
    border: 'none',
    borderTop: '2px solid #1C1917',
    margin: '0 0 24px',
  },
  hairlineRule: {
    border: 'none',
    borderTop: '1px solid #DDD5C7',
    margin: '24px 0',
  },
  articleSection: {
    margin: 0,
  },
  headline: {
    fontFamily: 'Georgia, "Times New Roman", Times, serif',
    fontSize: '26px',
    lineHeight: '1.25',
    fontWeight: 700,
    color: '#1C1917',
    margin: '0 0 10px',
  },
  headlineLink: {
    color: '#1C1917',
    textDecoration: 'none',
  },
  byline: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
    fontSize: '12px',
    color: '#66615C',
    margin: '0 0 20px',
  },
  summary: {
    fontFamily: 'Georgia, "Times New Roman", Times, serif',
    fontSize: '16px',
    lineHeight: '1.7',
    color: '#292524',
    margin: '0 0 24px',
  },
  summaryMuted: {
    fontFamily: 'Georgia, "Times New Roman", Times, serif',
    fontSize: '15px',
    lineHeight: '1.6',
    color: '#66615C',
    fontStyle: 'italic',
    margin: '0 0 24px',
  },
  ctaSection: {
    margin: '0',
  },
  ctaButton: {
    backgroundColor: '#1E40AF',
    color: '#FAF8F5',
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
    fontSize: '12px',
    fontWeight: 700,
    letterSpacing: '0.14em',
    textTransform: 'uppercase',
    textDecoration: 'none',
    padding: '12px 22px',
    display: 'inline-block',
  },
  radarSection: {
    backgroundColor: '#F2ECE1',
    border: '1px solid #DDD5C7',
    padding: '16px 18px',
    margin: 0,
  },
  radarHeading: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
    fontSize: '11px',
    fontWeight: 700,
    letterSpacing: '0.14em',
    textTransform: 'uppercase',
    color: '#B45309',
    margin: '0 0 8px',
  },
  radarIntro: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
    fontSize: '13px',
    lineHeight: '1.5',
    color: '#44403C',
    margin: '0 0 10px',
  },
  radarItem: {
    fontFamily:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif',
    fontSize: '13px',
    lineHeight: '1.5',
    color: '#1C1917',
    margin: '0 0 6px',
  },
  radarLink: {
    color: '#1E40AF',
    fontWeight: 700,
    textDecoration: 'underline',
  },
  radarSample: {
    color: '#57534E',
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

export default InstantAlertEmail;
