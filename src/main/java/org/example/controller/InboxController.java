package org.example.controller;

import lombok.RequiredArgsConstructor;
import org.example.service.ApplicationMessageService;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/me/conversations")
@RequiredArgsConstructor
public class InboxController {
    private final ApplicationMessageService messages;

    @GetMapping
    public ApplicationMessageService.Inbox list(@RequestParam(defaultValue = "0") int page,
                                                  @RequestParam(defaultValue = "") String q) {
        return messages.inbox(page, q.length() > 150 ? q.substring(0, 150) : q);
    }

    @GetMapping("/unread")
    public long unread() {
        return messages.unread();
    }

    @GetMapping("/job/{jobId}")
    public ApplicationMessageService.Access job(@PathVariable Long jobId) {
        return messages.accessForJob(jobId);
    }
}
