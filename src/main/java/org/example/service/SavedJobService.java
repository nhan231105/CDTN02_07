package org.example.service;

import lombok.RequiredArgsConstructor;
import org.example.common.DomainException;
import org.example.dto.SavedJobDTO;
import org.example.entity.*;
import org.example.repository.JobRepository;
import org.example.repository.SavedJobRepository;
import org.example.repository.UserRepository;
import org.example.repository.EmployerProfileRepository;
import org.example.repository.ApplicationRepository;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.example.security.CurrentUser;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.data.domain.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class SavedJobService {
    private final SavedJobRepository savedJobs;
    private final JobRepository jobs;
    private final UserRepository users;
    private final EmployerProfileRepository employers;
    private final ApplicationRepository applications;

    public Page<SavedJobDTO> list(Pageable pageable) {
        CurrentUser.requireRole(UserRole.STUDENT);
        Pageable page = PageRequest.of(Math.max(0, pageable.getPageNumber()), Math.max(1, Math.min(12, pageable.getPageSize())),
                Sort.by(Sort.Direction.DESC, "createdAt", "id"));
        long studentId = CurrentUser.id();
        var saved = savedJobs.findByStudentIdAndJobRemovedByAdminFalse(studentId, page);
        if (saved.isEmpty()) return saved.map(item -> SavedJobDTO.of(item, null, null));
        var employerIds = saved.stream().map(item -> item.getJob().getEmployer().getId()).distinct().toList();
        var profiles = employers.findAllById(employerIds).stream()
                .collect(Collectors.toMap(EmployerProfile::getUserId, Function.identity()));
        var jobIds = saved.stream().map(item -> item.getJob().getId()).toList();
        var applicationsByJob = applications.findByStudentIdAndJobIdIn(studentId, jobIds).stream()
                .collect(Collectors.toMap(item -> item.getJob().getId(), Function.identity()));
        return saved.map(item -> SavedJobDTO.of(item, profiles.get(item.getJob().getEmployer().getId()),
                applicationsByJob.get(item.getJob().getId())));
    }

    public List<Long> ids() {
        CurrentUser.requireRole(UserRole.STUDENT);
        return savedJobs.findJobIdsByStudentId(CurrentUser.id());
    }

    @Transactional
    public void save(Long jobId) {
        CurrentUser.requireRole(UserRole.STUDENT);
        Long studentId = CurrentUser.id();
        Job job = jobs.findById(jobId).orElseThrow(() -> new DomainException(404, "JOB_NOT_FOUND", "Không tìm thấy công việc"));
        if (Boolean.TRUE.equals(job.getRemovedByAdmin()) || job.getStatus() != JobStatus.OPEN
                || job.getDeadline().isBefore(LocalDate.now(ZoneId.of("Asia/Ho_Chi_Minh"))))
            throw new DomainException(409, "JOB_NOT_SAVABLE", "Tin tuyển dụng đã đóng hoặc hết hạn, không thể lưu");
        if (savedJobs.existsByStudentIdAndJobId(studentId, jobId)) return;
        User student = users.findById(studentId).orElseThrow(() -> new DomainException(401, "UNAUTHENTICATED", "Vui lòng đăng nhập"));
        SavedJob saved = new SavedJob();
        saved.setStudent(student);
        saved.setJob(job);
        try {
            savedJobs.saveAndFlush(saved);
        } catch (DataIntegrityViolationException duplicate) {
            // A concurrent request already saved it; the operation is idempotent.
        }
    }

    @Transactional
    public void remove(Long jobId) {
        CurrentUser.requireRole(UserRole.STUDENT);
        savedJobs.deleteByStudentIdAndJobId(CurrentUser.id(), jobId);
    }
}
