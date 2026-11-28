package org.example.service;

import lombok.RequiredArgsConstructor;
import org.example.common.DomainException;
import org.example.entity.*;
import org.example.repository.ApplicationMessageRepository;
import org.example.repository.StudentProfileRepository;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.example.security.CurrentUser;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.sql.Timestamp;
import java.util.Locale;
import java.util.List;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class ApplicationMessageService {
    private final ApplicationService applications;
    private final ApplicationMessageRepository messages;
    private final NotificationService notifications;
    private final StudentProfileRepository students;
    private final FileStorageService files;

    public Inbox inbox(int page, String query) {
        boolean student = isStudentParticipant();
        long viewer = CurrentUser.id();
        String text = query.strip().toLowerCase(Locale.ROOT);
        String pattern = text.isEmpty() ? "" : "%" + text.replace("!", "!!").replace("%", "!%").replace("_", "!_") + "%";
        var rows = messages.inbox(viewer, student, pattern, PageRequest.of(Math.max(0, page), 24));
        var items = rows.map(row -> new Summary(row.getApplicationId(), row.getJobId(), row.getJobTitle(),
                row.getParticipantId(), row.getParticipant(), row.getImageRef(), row.getLastBody(),
                timestamp(row.getLastSentAt()),
                row.getLastSenderId() != null && row.getLastSenderId().equals(viewer), row.getUnread()));
        return new Inbox(items.getContent(), items.hasNext(), messages.inboxUnread(viewer, student));
    }

    private static Instant timestamp(Object value) {
        if (value instanceof Instant instant) return instant;
        if (value instanceof OffsetDateTime offset) return offset.toInstant();
        if (value instanceof LocalDateTime local) return local.toInstant(ZoneOffset.UTC);
        if (value instanceof Timestamp sql) return sql.toInstant();
        return null;
    }

    public long unread() {
        return messages.inboxUnread(CurrentUser.id(), isStudentParticipant());
    }

    public Access accessForJob(Long jobId) {
        CurrentUser.requireRole(UserRole.STUDENT);
        var application = applications.getByJobAndStudent(jobId, CurrentUser.id());
        return application == null ? new Access(null, null) :
                new Access(application.getStatus() == ApplicationStatus.APPROVED ? application.getId() : null,
                        application.getStatus());
    }

    public ResponseEntity<byte[]> studentAvatar(Long id) {
        CurrentUser.requireRole(UserRole.EMPLOYER);
        var application = requireConversation(id);
        Long studentId = application.getStudent().getId();
        String ref = students.findById(studentId).map(StudentProfile::getAvatarRef).orElse(null);
        var image = files.requireOwned(ref, studentId);
        if (!image.getContentType().startsWith("image/")) {
            throw new DomainException(404, "FILE_NOT_FOUND", "Chưa có ảnh");
        }
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(image.getContentType()))
                .cacheControl(CacheControl.noStore()).header("X-Content-Type-Options", "nosniff")
                .body(files.read(image));
    }

    private static boolean isStudentParticipant() {
        if (CurrentUser.role() == UserRole.STUDENT) return true;
        CurrentUser.requireRole(UserRole.EMPLOYER);
        return false;
    }

    public record Inbox(List<Summary> conversations, boolean hasNext, long unread) {}
    public record Summary(Long applicationId, Long jobId, String jobTitle, Long participantId,
                          String participant, String imageRef, String lastBody, Instant lastSentAt,
                          boolean lastMine, long unread) {}
    public record Access(Long applicationId, ApplicationStatus status) {}

    public Conversation list(Long id, int page) {
        Application application = requireConversation(id);
        var slice = messages.findByApplicationIdOrderByIdDesc(id, PageRequest.of(Math.max(0, page), 30));
        User other = otherParticipant(application);
        return new Conversation(application.getJob().getTitle(), other.getFullName(),
                application.getJob().getId(), other.getId(),
                messages.countByApplicationIdAndRecipientIdAndReadAtIsNull(id, CurrentUser.id()),
                slice.hasNext(), slice.getContent().stream().map(ApplicationMessageService::view).toList());
    }

    @Transactional
    public Message send(Long id, String body) {
        Application application = requireConversation(id);
        String text = body.strip();
        if (text.isBlank()) throw new DomainException(400, "MESSAGE_REQUIRED", "Vui lòng nhập tin nhắn.");
        User other = otherParticipant(application);
        ApplicationMessage message = new ApplicationMessage();
        message.setApplicationId(id);
        message.setSenderId(CurrentUser.id());
        message.setRecipientId(other.getId());
        message.setBody(text);
        message.setSentAt(Instant.now());
        messages.saveAndFlush(message);
        notifications.createNotification(other.getId(),
                "Bạn có tin nhắn mới về vị trí " + application.getJob().getTitle(), "MESSAGE", id);
        return view(message);
    }

    @Transactional
    public void read(Long id, long through) {
        requireConversation(id);
        messages.markRead(id, CurrentUser.id(), through, Instant.now());
    }

    private Application requireConversation(Long id) {
        Application application = applications.getApplicationById(id);
        boolean student = application.getStudent().getId().equals(CurrentUser.id());
        CurrentUser.requireRole(student ? UserRole.STUDENT : UserRole.EMPLOYER);
        if (application.getStatus() != ApplicationStatus.APPROVED) {
            throw new DomainException(403, "CONVERSATION_UNAVAILABLE", "Hội thoại mở sau khi ứng viên được nhận.");
        }
        return application;
    }

    private User otherParticipant(Application application) {
        return application.getStudent().getId().equals(CurrentUser.id())
                ? application.getJob().getEmployer() : application.getStudent();
    }

    private static Message view(ApplicationMessage message) {
        return new Message(message.getId(), message.getSenderId().equals(CurrentUser.id()),
                message.getBody(), message.getSentAt(), message.getReadAt());
    }

    public record Conversation(String jobTitle, String participant, Long jobId, Long participantId,
                               long unread, boolean hasOlder, List<Message> messages) {}
    public record Message(Long id, boolean mine, String body, Instant sentAt, Instant readAt) {}
}
