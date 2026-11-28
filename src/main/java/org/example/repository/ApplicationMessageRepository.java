package org.example.repository;

import org.example.entity.ApplicationMessage;
import org.springframework.data.domain.*;
import org.springframework.data.jpa.repository.*;
import java.time.Instant;


public interface ApplicationMessageRepository extends JpaRepository<ApplicationMessage, Long> {
    @Query(value = """
            SELECT a.id AS applicationId, j.id AS jobId, j.title AS jobTitle,
                   peer.id AS participantId,
                   COALESCE(NULLIF(ep.org_name, ''), peer.full_name) AS participant,
                   CASE WHEN :student THEN ep.logo_ref ELSE sp.avatar_ref END AS imageRef,
                   last.body AS lastBody, last.sent_at AS lastSentAt, last.sender_id AS lastSenderId,
                   (SELECT COUNT(*) FROM application_messages unread
                     WHERE unread.application_id = a.id AND unread.recipient_id = :viewer
                       AND unread.read_at IS NULL) AS unread
            FROM applications a JOIN jobs j ON j.id = a.job_id
            JOIN users peer ON peer.id = CASE WHEN :student THEN j.employer_id ELSE a.student_id END
            LEFT JOIN employer_profiles ep ON :student AND ep.user_id = peer.id
            LEFT JOIN student_profiles sp ON NOT :student AND sp.user_id = peer.id
            LEFT JOIN application_messages last ON last.id = (
                 SELECT MAX(m.id) FROM application_messages m WHERE m.application_id = a.id
            )
            WHERE a.status = 'APPROVED'
              AND ((:student AND a.student_id = :viewer) OR (NOT :student AND j.employer_id = :viewer))
              AND (:query = '' OR LOWER(j.title) LIKE :query ESCAPE '!'
                   OR LOWER(COALESCE(NULLIF(ep.org_name, ''), peer.full_name)) LIKE :query ESCAPE '!'
                   OR LOWER(last.body) LIKE :query ESCAPE '!')
            ORDER BY CASE WHEN last.id IS NULL THEN 1 ELSE 0 END, last.sent_at DESC, last.id DESC, a.id DESC
            """, nativeQuery = true)
    Slice<InboxRow> inbox(long viewer, boolean student, String query, Pageable page);

    @Query(value = """
            SELECT COUNT(*) FROM application_messages m
            JOIN applications a ON a.id = m.application_id JOIN jobs j ON j.id = a.job_id
            WHERE m.recipient_id = :viewer AND m.read_at IS NULL AND a.status = 'APPROVED'
              AND ((:student AND a.student_id = :viewer) OR (NOT :student AND j.employer_id = :viewer))
            """, nativeQuery = true)
    long inboxUnread(long viewer, boolean student);

    interface InboxRow {
        Long getApplicationId();
        Long getJobId();
        String getJobTitle();
        Long getParticipantId();
        String getParticipant();
        String getImageRef();
        String getLastBody();
        Object getLastSentAt();
        Long getLastSenderId();
        long getUnread();
    }

    Slice<ApplicationMessage> findByApplicationIdOrderByIdDesc(Long applicationId, Pageable pageable);

    long countByApplicationIdAndRecipientIdAndReadAtIsNull(Long applicationId, Long recipientId);

    @Modifying
    @Query("""
            update ApplicationMessage m set m.readAt = :now
            where m.applicationId = :applicationId and m.recipientId = :recipientId
              and m.id <= :through and m.readAt is null
            """)
    int markRead(Long applicationId, Long recipientId, long through, Instant now);
}
